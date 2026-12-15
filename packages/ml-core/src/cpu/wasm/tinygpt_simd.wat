;; NeuroArena TinyGPT WebAssembly SIMD128 Compute Kernel (v2 - Full Hot-Loop Coverage)
;; Built reproducibly via scripts/build-wasm-kernel.mjs (pinned wabt@1.0.36, --enable-simd [--enable-threads]).
;; Operates on caller-imported linear memory (non-shared for 1T fallback, shared for SAB multi-thread pool).
;; All pointers are byte offsets into f32/u32 linear memory.

(module
  (import "env" "memory" (memory 1))

  ;; -------------------------------------------------------------------------
  ;; Internal Helper: Fast accurate f32 exp(x) (< 2e-7 rel err on [-87, 88])
  ;; -------------------------------------------------------------------------
  (func $exp_f32 (param $x f32) (result f32)
    (local $xc f32) (local $kf f32) (local $k i32) (local $r f32) (local $p f32) (local $pow2 f32)
    ;; Clamp to prevent underflow/overflow
    (local.set $xc (f32.min (f32.max (local.get $x) (f32.const -87.0)) (f32.const 88.0)))
    ;; k = floor(x / ln(2) + 0.5)
    (local.set $kf (f32.floor (f32.add (f32.mul (local.get $xc) (f32.const 1.4426950408889634)) (f32.const 0.5))))
    (local.set $k (i32.trunc_f32_s (local.get $kf)))
    ;; r = x - k * ln(2)
    (local.set $r (f32.sub (local.get $xc) (f32.mul (local.get $kf) (f32.const 0.6931471805599453))))
    ;; Degree-6 Horner polynomial on r in [-0.3466, 0.3466] (full f32 accuracy)
    (local.set $p (f32.add (f32.const 0.008333334) (f32.mul (local.get $r) (f32.const 0.0013888889))))
    (local.set $p (f32.add (f32.const 0.041666668) (f32.mul (local.get $r) (local.get $p))))
    (local.set $p (f32.add (f32.const 0.16666667) (f32.mul (local.get $r) (local.get $p))))
    (local.set $p (f32.add (f32.const 0.5) (f32.mul (local.get $r) (local.get $p))))
    (local.set $p (f32.add (f32.const 1.0) (f32.mul (local.get $r) (local.get $p))))
    (local.set $p (f32.add (f32.const 1.0) (f32.mul (local.get $r) (local.get $p))))
    ;; 2^k via IEEE-754 exponent bits
    (local.set $pow2 (f32.reinterpret_i32 (i32.shl (i32.add (local.get $k) (i32.const 127)) (i32.const 23))))
    (f32.mul (local.get $p) (local.get $pow2))
  )

  ;; -------------------------------------------------------------------------
  ;; Internal Helper: Fast accurate f32 ln(x) for x > 0 (< 2e-7 rel err)
  ;; -------------------------------------------------------------------------
  (func $ln_f32 (param $x f32) (result f32)
    (local $bits i32) (local $exp i32) (local $m f32) (local $y f32) (local $y2 f32) (local $poly f32)
    (local.set $bits (i32.reinterpret_f32 (f32.max (local.get $x) (f32.const 1e-30))))
    (local.set $exp (i32.sub (i32.shr_u (local.get $bits) (i32.const 23)) (i32.const 127)))
    ;; Mantissa m in [1, 2)
    (local.set $m (f32.reinterpret_i32 (i32.or (i32.and (local.get $bits) (i32.const 0x007fffff)) (i32.const 0x3f800000))))
    ;; Shift to [sqrt(0.5), sqrt(2)] for faster convergence
    (if (f32.gt (local.get $m) (f32.const 1.41421356))
      (then
        (local.set $m (f32.mul (local.get $m) (f32.const 0.5)))
        (local.set $exp (i32.add (local.get $exp) (i32.const 1)))
      )
    )
    (local.set $y (f32.div (f32.sub (local.get $m) (f32.const 1.0)) (f32.add (local.get $m) (f32.const 1.0))))
    (local.set $y2 (f32.mul (local.get $y) (local.get $y)))
    (local.set $poly
      (f32.add
        (f32.const 1.0)
        (f32.mul
          (local.get $y2)
          (f32.add
            (f32.const 0.33333334)
            (f32.mul
              (local.get $y2)
              (f32.add (f32.const 0.2) (f32.mul (local.get $y2) (f32.const 0.14285715)))
            )
          )
        )
      )
    )
    (f32.add
      (f32.mul (f32.convert_i32_s (local.get $exp)) (f32.const 0.6931471805599453))
      (f32.mul (f32.const 2.0) (f32.mul (local.get $y) (local.get $poly)))
    )
  )

  ;; -------------------------------------------------------------------------
  ;; Internal Helper: Fast accurate f32 tanh(x)
  ;; -------------------------------------------------------------------------
  (func $tanh_f32 (param $x f32) (result f32)
    (local $e2 f32)
    (if (f32.gt (local.get $x) (f32.const 10.0)) (then (return (f32.const 1.0))))
    (if (f32.lt (local.get $x) (f32.const -10.0)) (then (return (f32.const -1.0))))
    (local.set $e2 (call $exp_f32 (f32.mul (f32.const 2.0) (local.get $x))))
    (f32.div (f32.sub (local.get $e2) (f32.const 1.0)) (f32.add (local.get $e2) (f32.const 1.0)))
  )

  ;; -------------------------------------------------------------------------
  ;; 1. C[mStart..mEnd, 0..N] = A[mStart..mEnd, 0..K] * B[0..K, 0..N]
  ;;    Cache-friendly i-k-j order with SIMD128 f32x4 inner loop over j.
  ;; -------------------------------------------------------------------------
  (func (export "matmul_f32")
    (param $aPtr i32) (param $bPtr i32) (param $cPtr i32)
    (param $mStart i32) (param $mEnd i32) (param $K i32) (param $N i32)
    (local $i i32) (local $k i32) (local $j i32)
    (local $n4 i32) (local $aRow i32) (local $cRow i32) (local $bRow i32)
    (local $aVal f32) (local $aVec v128) (local $cOff i32) (local $bOff i32)

    (local.set $n4 (i32.and (local.get $N) (i32.const -4)))

    ;; Zero C[mStart..mEnd, :]
    (local.set $i (local.get $mStart))
    (block $zDone
      (loop $zRow
        (br_if $zDone (i32.ge_u (local.get $i) (local.get $mEnd)))
        (local.set $cRow (i32.add (local.get $cPtr) (i32.shl (i32.mul (local.get $i) (local.get $N)) (i32.const 2))))
        (local.set $j (i32.const 0))
        (block $zColDone
          (loop $zCol
            (br_if $zColDone (i32.ge_u (local.get $j) (local.get $n4)))
            (v128.store (i32.add (local.get $cRow) (i32.shl (local.get $j) (i32.const 2))) (f32x4.splat (f32.const 0)))
            (local.set $j (i32.add (local.get $j) (i32.const 4)))
            (br $zCol)
          )
        )
        (block $zTailDone
          (loop $zTail
            (br_if $zTailDone (i32.ge_u (local.get $j) (local.get $N)))
            (f32.store (i32.add (local.get $cRow) (i32.shl (local.get $j) (i32.const 2))) (f32.const 0))
            (local.set $j (i32.add (local.get $j) (i32.const 1)))
            (br $zTail)
          )
        )
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br $zRow)
      )
    )

    ;; Accumulate A * B
    (local.set $i (local.get $mStart))
    (block $iDone
      (loop $iLoop
        (br_if $iDone (i32.ge_u (local.get $i) (local.get $mEnd)))
        (local.set $aRow (i32.add (local.get $aPtr) (i32.shl (i32.mul (local.get $i) (local.get $K)) (i32.const 2))))
        (local.set $cRow (i32.add (local.get $cPtr) (i32.shl (i32.mul (local.get $i) (local.get $N)) (i32.const 2))))
        (local.set $k (i32.const 0))
        (block $kDone
          (loop $kLoop
            (br_if $kDone (i32.ge_u (local.get $k) (local.get $K)))
            (local.set $aVal (f32.load (i32.add (local.get $aRow) (i32.shl (local.get $k) (i32.const 2)))))
            (if (f32.ne (local.get $aVal) (f32.const 0))
              (then
                (local.set $aVec (f32x4.splat (local.get $aVal)))
                (local.set $bRow (i32.add (local.get $bPtr) (i32.shl (i32.mul (local.get $k) (local.get $N)) (i32.const 2))))
                (local.set $j (i32.const 0))
                (block $jDone
                  (loop $jLoop
                    (br_if $jDone (i32.ge_u (local.get $j) (local.get $n4)))
                    (local.set $cOff (i32.add (local.get $cRow) (i32.shl (local.get $j) (i32.const 2))))
                    (local.set $bOff (i32.add (local.get $bRow) (i32.shl (local.get $j) (i32.const 2))))
                    (v128.store
                      (local.get $cOff)
                      (f32x4.add
                        (v128.load (local.get $cOff))
                        (f32x4.mul (local.get $aVec) (v128.load (local.get $bOff)))
                      )
                    )
                    (local.set $j (i32.add (local.get $j) (i32.const 4)))
                    (br $jLoop)
                  )
                )
                (block $jTailDone
                  (loop $jTail
                    (br_if $jTailDone (i32.ge_u (local.get $j) (local.get $N)))
                    (local.set $cOff (i32.add (local.get $cRow) (i32.shl (local.get $j) (i32.const 2))))
                    (local.set $bOff (i32.add (local.get $bRow) (i32.shl (local.get $j) (i32.const 2))))
                    (f32.store
                      (local.get $cOff)
                      (f32.add (f32.load (local.get $cOff)) (f32.mul (local.get $aVal) (f32.load (local.get $bOff))))
                    )
                    (local.set $j (i32.add (local.get $j) (i32.const 1)))
                    (br $jTail)
                  )
                )
              )
            )
            (local.set $k (i32.add (local.get $k) (i32.const 1)))
            (br $kLoop)
          )
        )
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br $iLoop)
      )
    )
  )

  ;; -------------------------------------------------------------------------
  ;; 2. C[mStart..mEnd, nStart..nEnd] (+)= A[mStart..mEnd, 0..K] * B[nStart..nEnd, 0..K]^T
  ;;    Supports both batch-row AND column-tile splitting (e.g. vocab projection).
  ;; -------------------------------------------------------------------------
  (func (export "matmul_bt_f32")
    (param $aPtr i32) (param $bPtr i32) (param $cPtr i32)
    (param $mStart i32) (param $mEnd i32) (param $K i32) (param $N i32)
    (param $clearC i32) (param $nStart i32) (param $nEnd i32)
    (local $i i32) (local $j i32) (local $k i32) (local $k4 i32)
    (local $aRow i32) (local $bRow i32) (local $cOff i32)
    (local $acc v128) (local $sum f32)

    (local.set $k4 (i32.and (local.get $K) (i32.const -4)))
    (local.set $i (local.get $mStart))
    (block $iDone
      (loop $iLoop
        (br_if $iDone (i32.ge_u (local.get $i) (local.get $mEnd)))
        (local.set $aRow (i32.add (local.get $aPtr) (i32.shl (i32.mul (local.get $i) (local.get $K)) (i32.const 2))))
        (local.set $j (local.get $nStart))
        (block $jDone
          (loop $jLoop
            (br_if $jDone (i32.ge_u (local.get $j) (local.get $nEnd)))
            (local.set $bRow (i32.add (local.get $bPtr) (i32.shl (i32.mul (local.get $j) (local.get $K)) (i32.const 2))))
            (local.set $acc (f32x4.splat (f32.const 0)))
            (local.set $k (i32.const 0))
            (block $kDone
              (loop $kLoop
                (br_if $kDone (i32.ge_u (local.get $k) (local.get $k4)))
                (local.set $acc
                  (f32x4.add
                    (local.get $acc)
                    (f32x4.mul
                      (v128.load (i32.add (local.get $aRow) (i32.shl (local.get $k) (i32.const 2))))
                      (v128.load (i32.add (local.get $bRow) (i32.shl (local.get $k) (i32.const 2))))
                    )
                  )
                )
                (local.set $k (i32.add (local.get $k) (i32.const 4)))
                (br $kLoop)
              )
            )
            (local.set $sum
              (f32.add
                (f32.add (f32x4.extract_lane 0 (local.get $acc)) (f32x4.extract_lane 1 (local.get $acc)))
                (f32.add (f32x4.extract_lane 2 (local.get $acc)) (f32x4.extract_lane 3 (local.get $acc)))
              )
            )
            (block $kTailDone
              (loop $kTail
                (br_if $kTailDone (i32.ge_u (local.get $k) (local.get $K)))
                (local.set $sum
                  (f32.add
                    (local.get $sum)
                    (f32.mul
                      (f32.load (i32.add (local.get $aRow) (i32.shl (local.get $k) (i32.const 2))))
                      (f32.load (i32.add (local.get $bRow) (i32.shl (local.get $k) (i32.const 2))))
                    )
                  )
                )
                (local.set $k (i32.add (local.get $k) (i32.const 1)))
                (br $kTail)
              )
            )
            (local.set $cOff (i32.add (local.get $cPtr) (i32.shl (i32.add (i32.mul (local.get $i) (local.get $N)) (local.get $j)) (i32.const 2))))
            (if (local.get $clearC)
              (then (f32.store (local.get $cOff) (local.get $sum)))
              (else (f32.store (local.get $cOff) (f32.add (f32.load (local.get $cOff)) (local.get $sum))))
            )
            (local.set $j (i32.add (local.get $j) (i32.const 1)))
            (br $jLoop)
          )
        )
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br $iLoop)
      )
    )
  )

  ;; -------------------------------------------------------------------------
  ;; 3. C[kStart..kEnd, 0..N] += A[mStart..mEnd, kStart..kEnd]^T * B[mStart..mEnd, 0..N]
  ;;    Supports both batch-row slice (mStart..mEnd) and k-tile slice (kStart..kEnd).
  ;; -------------------------------------------------------------------------
  (func (export "matmul_add_at_f32")
    (param $aPtr i32) (param $bPtr i32) (param $cPtr i32)
    (param $mStart i32) (param $mEnd i32) (param $K i32) (param $N i32)
    (param $kStart i32) (param $kEnd i32)
    (local $k i32) (local $i i32) (local $j i32) (local $n4 i32)
    (local $cRow i32) (local $bRow i32) (local $aVal f32) (local $aVec v128)
    (local $cOff i32) (local $bOff i32)

    (local.set $n4 (i32.and (local.get $N) (i32.const -4)))
    (local.set $k (local.get $kStart))
    (block $kDone
      (loop $kLoop
        (br_if $kDone (i32.ge_u (local.get $k) (local.get $kEnd)))
        (local.set $cRow (i32.add (local.get $cPtr) (i32.shl (i32.mul (local.get $k) (local.get $N)) (i32.const 2))))
        (local.set $i (local.get $mStart))
        (block $iDone
          (loop $iLoop
            (br_if $iDone (i32.ge_u (local.get $i) (local.get $mEnd)))
            (local.set $aVal (f32.load (i32.add (local.get $aPtr) (i32.shl (i32.add (i32.mul (local.get $i) (local.get $K)) (local.get $k)) (i32.const 2)))))
            (if (f32.ne (local.get $aVal) (f32.const 0))
              (then
                (local.set $aVec (f32x4.splat (local.get $aVal)))
                (local.set $bRow (i32.add (local.get $bPtr) (i32.shl (i32.mul (local.get $i) (local.get $N)) (i32.const 2))))
                (local.set $j (i32.const 0))
                (block $jDone
                  (loop $jLoop
                    (br_if $jDone (i32.ge_u (local.get $j) (local.get $n4)))
                    (local.set $cOff (i32.add (local.get $cRow) (i32.shl (local.get $j) (i32.const 2))))
                    (local.set $bOff (i32.add (local.get $bRow) (i32.shl (local.get $j) (i32.const 2))))
                    (v128.store
                      (local.get $cOff)
                      (f32x4.add (v128.load (local.get $cOff)) (f32x4.mul (local.get $aVec) (v128.load (local.get $bOff))))
                    )
                    (local.set $j (i32.add (local.get $j) (i32.const 4)))
                    (br $jLoop)
                  )
                )
                (block $jTailDone
                  (loop $jTail
                    (br_if $jTailDone (i32.ge_u (local.get $j) (local.get $N)))
                    (local.set $cOff (i32.add (local.get $cRow) (i32.shl (local.get $j) (i32.const 2))))
                    (local.set $bOff (i32.add (local.get $bRow) (i32.shl (local.get $j) (i32.const 2))))
                    (f32.store
                      (local.get $cOff)
                      (f32.add (f32.load (local.get $cOff)) (f32.mul (local.get $aVal) (f32.load (local.get $bOff))))
                    )
                    (local.set $j (i32.add (local.get $j) (i32.const 1)))
                    (br $jTail)
                  )
                )
              )
            )
            (local.set $i (i32.add (local.get $i) (i32.const 1)))
            (br $iLoop)
          )
        )
        (local.set $k (i32.add (local.get $k) (i32.const 1)))
        (br $kLoop)
      )
    )
  )

  ;; -------------------------------------------------------------------------
  ;; 4. SIMD128 Bias Add Forward & Backward, Vector Add & Accumulate
  ;; -------------------------------------------------------------------------
  (func (export "add_bias_f32")
    (param $xPtr i32) (param $bPtr i32) (param $mStart i32) (param $mEnd i32) (param $D i32)
    (local $i i32) (local $j i32) (local $d4 i32) (local $row i32) (local $off i32)
    (local.set $d4 (i32.and (local.get $D) (i32.const -4)))
    (local.set $i (local.get $mStart))
    (block $iDone
      (loop $iLoop
        (br_if $iDone (i32.ge_u (local.get $i) (local.get $mEnd)))
        (local.set $row (i32.add (local.get $xPtr) (i32.shl (i32.mul (local.get $i) (local.get $D)) (i32.const 2))))
        (local.set $j (i32.const 0))
        (block $jDone
          (loop $jLoop
            (br_if $jDone (i32.ge_u (local.get $j) (local.get $d4)))
            (local.set $off (i32.shl (local.get $j) (i32.const 2)))
            (v128.store (i32.add (local.get $row) (local.get $off))
              (f32x4.add (v128.load (i32.add (local.get $row) (local.get $off))) (v128.load (i32.add (local.get $bPtr) (local.get $off)))))
            (local.set $j (i32.add (local.get $j) (i32.const 4)))
            (br $jLoop)
          )
        )
        (block $tDone
          (loop $tLoop
            (br_if $tDone (i32.ge_u (local.get $j) (local.get $D)))
            (local.set $off (i32.shl (local.get $j) (i32.const 2)))
            (f32.store (i32.add (local.get $row) (local.get $off))
              (f32.add (f32.load (i32.add (local.get $row) (local.get $off))) (f32.load (i32.add (local.get $bPtr) (local.get $off)))))
            (local.set $j (i32.add (local.get $j) (i32.const 1)))
            (br $tLoop)
          )
        )
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br $iLoop)
      )
    )
  )

  (func (export "add_bias_bwd_f32")
    (param $dxPtr i32) (param $dbPtr i32) (param $mStart i32) (param $mEnd i32) (param $D i32)
    (local $i i32) (local $j i32) (local $d4 i32) (local $row i32) (local $off i32)
    (local.set $d4 (i32.and (local.get $D) (i32.const -4)))
    (local.set $i (local.get $mStart))
    (block $iDone
      (loop $iLoop
        (br_if $iDone (i32.ge_u (local.get $i) (local.get $mEnd)))
        (local.set $row (i32.add (local.get $dxPtr) (i32.shl (i32.mul (local.get $i) (local.get $D)) (i32.const 2))))
        (local.set $j (i32.const 0))
        (block $jDone
          (loop $jLoop
            (br_if $jDone (i32.ge_u (local.get $j) (local.get $d4)))
            (local.set $off (i32.shl (local.get $j) (i32.const 2)))
            (v128.store (i32.add (local.get $dbPtr) (local.get $off))
              (f32x4.add (v128.load (i32.add (local.get $dbPtr) (local.get $off))) (v128.load (i32.add (local.get $row) (local.get $off)))))
            (local.set $j (i32.add (local.get $j) (i32.const 4)))
            (br $jLoop)
          )
        )
        (block $tDone
          (loop $tLoop
            (br_if $tDone (i32.ge_u (local.get $j) (local.get $D)))
            (local.set $off (i32.shl (local.get $j) (i32.const 2)))
            (f32.store (i32.add (local.get $dbPtr) (local.get $off))
              (f32.add (f32.load (i32.add (local.get $dbPtr) (local.get $off))) (f32.load (i32.add (local.get $row) (local.get $off)))))
            (local.set $j (i32.add (local.get $j) (i32.const 1)))
            (br $tLoop)
          )
        )
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br $iLoop)
      )
    )
  )

  (func (export "vec_add_f32")
    (param $aPtr i32) (param $bPtr i32) (param $outPtr i32) (param $start i32) (param $end i32)
    (local $i i32) (local $end4 i32) (local $off i32)
    (local.set $i (local.get $start))
    (local.set $end4 (i32.sub (local.get $end) (i32.and (i32.sub (local.get $end) (local.get $start)) (i32.const 3))))
    (block $done
      (loop $lp
        (br_if $done (i32.ge_u (local.get $i) (local.get $end4)))
        (local.set $off (i32.shl (local.get $i) (i32.const 2)))
        (v128.store (i32.add (local.get $outPtr) (local.get $off))
          (f32x4.add (v128.load (i32.add (local.get $aPtr) (local.get $off))) (v128.load (i32.add (local.get $bPtr) (local.get $off)))))
        (local.set $i (i32.add (local.get $i) (i32.const 4)))
        (br $lp)
      )
    )
    (block $tDone
      (loop $tLp
        (br_if $tDone (i32.ge_u (local.get $i) (local.get $end)))
        (local.set $off (i32.shl (local.get $i) (i32.const 2)))
        (f32.store (i32.add (local.get $outPtr) (local.get $off))
          (f32.add (f32.load (i32.add (local.get $aPtr) (local.get $off))) (f32.load (i32.add (local.get $bPtr) (local.get $off)))))
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br $tLp)
      )
    )
  )

  (func (export "vec_acc_f32")
    (param $dstPtr i32) (param $srcPtr i32) (param $start i32) (param $end i32)
    (local $i i32) (local $end4 i32) (local $off i32)
    (local.set $i (local.get $start))
    (local.set $end4 (i32.sub (local.get $end) (i32.and (i32.sub (local.get $end) (local.get $start)) (i32.const 3))))
    (block $done
      (loop $lp
        (br_if $done (i32.ge_u (local.get $i) (local.get $end4)))
        (local.set $off (i32.shl (local.get $i) (i32.const 2)))
        (v128.store (i32.add (local.get $dstPtr) (local.get $off))
          (f32x4.add (v128.load (i32.add (local.get $dstPtr) (local.get $off))) (v128.load (i32.add (local.get $srcPtr) (local.get $off)))))
        (local.set $i (i32.add (local.get $i) (i32.const 4)))
        (br $lp)
      )
    )
    (block $tDone
      (loop $tLp
        (br_if $tDone (i32.ge_u (local.get $i) (local.get $end)))
        (local.set $off (i32.shl (local.get $i) (i32.const 2)))
        (f32.store (i32.add (local.get $dstPtr) (local.get $off))
          (f32.add (f32.load (i32.add (local.get $dstPtr) (local.get $off))) (f32.load (i32.add (local.get $srcPtr) (local.get $off)))))
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br $tLp)
      )
    )
  )

  ;; -------------------------------------------------------------------------
  ;; 5. SIMD128 Embedding Gather (Forward) & Scatter (Backward)
  ;; -------------------------------------------------------------------------
  (func (export "embed_fwd_f32")
    (param $inPtr i32) (param $tokPtr i32) (param $posPtr i32) (param $outPtr i32)
    (param $bStart i32) (param $bEnd i32) (param $T i32) (param $D i32)
    (local $b i32) (local $t i32) (local $d i32) (local $d4 i32)
    (local $m i32) (local $tok i32) (local $tRow i32) (local $pRow i32) (local $oRow i32) (local $off i32)

    (local.set $d4 (i32.and (local.get $D) (i32.const -4)))
    (local.set $b (local.get $bStart))
    (block $bDone
      (loop $bLoop
        (br_if $bDone (i32.ge_u (local.get $b) (local.get $bEnd)))
        (local.set $t (i32.const 0))
        (block $tDone
          (loop $tLoop
            (br_if $tDone (i32.ge_u (local.get $t) (local.get $T)))
            (local.set $m (i32.add (i32.mul (local.get $b) (local.get $T)) (local.get $t)))
            (local.set $tok (i32.load (i32.add (local.get $inPtr) (i32.shl (local.get $m) (i32.const 2)))))
            (local.set $tRow (i32.add (local.get $tokPtr) (i32.shl (i32.mul (local.get $tok) (local.get $D)) (i32.const 2))))
            (local.set $pRow (i32.add (local.get $posPtr) (i32.shl (i32.mul (local.get $t) (local.get $D)) (i32.const 2))))
            (local.set $oRow (i32.add (local.get $outPtr) (i32.shl (i32.mul (local.get $m) (local.get $D)) (i32.const 2))))
            (local.set $d (i32.const 0))
            (block $dDone
              (loop $dLoop
                (br_if $dDone (i32.ge_u (local.get $d) (local.get $d4)))
                (local.set $off (i32.shl (local.get $d) (i32.const 2)))
                (v128.store (i32.add (local.get $oRow) (local.get $off))
                  (f32x4.add (v128.load (i32.add (local.get $tRow) (local.get $off))) (v128.load (i32.add (local.get $pRow) (local.get $off)))))
                (local.set $d (i32.add (local.get $d) (i32.const 4)))
                (br $dLoop)
              )
            )
            (block $dTailDone
              (loop $dTail
                (br_if $dTailDone (i32.ge_u (local.get $d) (local.get $D)))
                (local.set $off (i32.shl (local.get $d) (i32.const 2)))
                (f32.store (i32.add (local.get $oRow) (local.get $off))
                  (f32.add (f32.load (i32.add (local.get $tRow) (local.get $off))) (f32.load (i32.add (local.get $pRow) (local.get $off)))))
                (local.set $d (i32.add (local.get $d) (i32.const 1)))
                (br $dTail)
              )
            )
            (local.set $t (i32.add (local.get $t) (i32.const 1)))
            (br $tLoop)
          )
        )
        (local.set $b (i32.add (local.get $b) (i32.const 1)))
        (br $bLoop)
      )
    )
  )

  (func (export "embed_bwd_f32")
    (param $inPtr i32) (param $dxPtr i32) (param $dTokPtr i32) (param $dPosPtr i32)
    (param $bStart i32) (param $bEnd i32) (param $T i32) (param $D i32)
    (local $b i32) (local $t i32) (local $d i32) (local $d4 i32)
    (local $m i32) (local $tok i32) (local $tRow i32) (local $pRow i32) (local $sRow i32) (local $off i32)
    (local $gv v128) (local $gs f32)

    (local.set $d4 (i32.and (local.get $D) (i32.const -4)))
    (local.set $b (local.get $bStart))
    (block $bDone
      (loop $bLoop
        (br_if $bDone (i32.ge_u (local.get $b) (local.get $bEnd)))
        (local.set $t (i32.const 0))
        (block $tDone
          (loop $tLoop
            (br_if $tDone (i32.ge_u (local.get $t) (local.get $T)))
            (local.set $m (i32.add (i32.mul (local.get $b) (local.get $T)) (local.get $t)))
            (local.set $tok (i32.load (i32.add (local.get $inPtr) (i32.shl (local.get $m) (i32.const 2)))))
            (local.set $sRow (i32.add (local.get $dxPtr) (i32.shl (i32.mul (local.get $m) (local.get $D)) (i32.const 2))))
            (local.set $tRow (i32.add (local.get $dTokPtr) (i32.shl (i32.mul (local.get $tok) (local.get $D)) (i32.const 2))))
            (local.set $pRow (i32.add (local.get $dPosPtr) (i32.shl (i32.mul (local.get $t) (local.get $D)) (i32.const 2))))
            (local.set $d (i32.const 0))
            (block $dDone
              (loop $dLoop
                (br_if $dDone (i32.ge_u (local.get $d) (local.get $d4)))
                (local.set $off (i32.shl (local.get $d) (i32.const 2)))
                (local.set $gv (v128.load (i32.add (local.get $sRow) (local.get $off))))
                (v128.store (i32.add (local.get $tRow) (local.get $off))
                  (f32x4.add (v128.load (i32.add (local.get $tRow) (local.get $off))) (local.get $gv)))
                (v128.store (i32.add (local.get $pRow) (local.get $off))
                  (f32x4.add (v128.load (i32.add (local.get $pRow) (local.get $off))) (local.get $gv)))
                (local.set $d (i32.add (local.get $d) (i32.const 4)))
                (br $dLoop)
              )
            )
            (block $dTailDone
              (loop $dTail
                (br_if $dTailDone (i32.ge_u (local.get $d) (local.get $D)))
                (local.set $off (i32.shl (local.get $d) (i32.const 2)))
                (local.set $gs (f32.load (i32.add (local.get $sRow) (local.get $off))))
                (f32.store (i32.add (local.get $tRow) (local.get $off))
                  (f32.add (f32.load (i32.add (local.get $tRow) (local.get $off))) (local.get $gs)))
                (f32.store (i32.add (local.get $pRow) (local.get $off))
                  (f32.add (f32.load (i32.add (local.get $pRow) (local.get $off))) (local.get $gs)))
                (local.set $d (i32.add (local.get $d) (i32.const 1)))
                (br $dTail)
              )
            )
            (local.set $t (i32.add (local.get $t) (i32.const 1)))
            (br $tLoop)
          )
        )
        (local.set $b (i32.add (local.get $b) (i32.const 1)))
        (br $bLoop)
      )
    )
  )

  ;; -------------------------------------------------------------------------
  ;; 6. Fused SIMD128 LayerNorm Forward & Backward (sliced mStart..mEnd)
  ;; -------------------------------------------------------------------------
  (func (export "layernorm_fwd_f32")
    (param $xPtr i32) (param $gPtr i32) (param $bPtr i32)
    (param $outPtr i32) (param $meanPtr i32) (param $rstdPtr i32)
    (param $mStart i32) (param $mEnd i32) (param $D i32) (param $eps f32)
    (local $i i32) (local $j i32) (local $d4 i32)
    (local $xRow i32) (local $oRow i32)
    (local $acc v128) (local $mean f32) (local $meanV v128)
    (local $varSum f32) (local $diff v128) (local $rstd f32) (local $rstdV v128)
    (local $df f32) (local $off i32)

    (local.set $d4 (i32.and (local.get $D) (i32.const -4)))
    (local.set $df (f32.convert_i32_u (local.get $D)))
    (local.set $i (local.get $mStart))
    (block $iDone
      (loop $iLoop
        (br_if $iDone (i32.ge_u (local.get $i) (local.get $mEnd)))
        (local.set $xRow (i32.add (local.get $xPtr) (i32.shl (i32.mul (local.get $i) (local.get $D)) (i32.const 2))))
        (local.set $oRow (i32.add (local.get $outPtr) (i32.shl (i32.mul (local.get $i) (local.get $D)) (i32.const 2))))

        ;; Mean
        (local.set $acc (f32x4.splat (f32.const 0)))
        (local.set $j (i32.const 0))
        (block $mDone
          (loop $mLoop
            (br_if $mDone (i32.ge_u (local.get $j) (local.get $d4)))
            (local.set $acc (f32x4.add (local.get $acc) (v128.load (i32.add (local.get $xRow) (i32.shl (local.get $j) (i32.const 2))))))
            (local.set $j (i32.add (local.get $j) (i32.const 4)))
            (br $mLoop)
          )
        )
        (local.set $mean
          (f32.add
            (f32.add (f32x4.extract_lane 0 (local.get $acc)) (f32x4.extract_lane 1 (local.get $acc)))
            (f32.add (f32x4.extract_lane 2 (local.get $acc)) (f32x4.extract_lane 3 (local.get $acc)))
          )
        )
        (block $mTailDone
          (loop $mTail
            (br_if $mTailDone (i32.ge_u (local.get $j) (local.get $D)))
            (local.set $mean (f32.add (local.get $mean) (f32.load (i32.add (local.get $xRow) (i32.shl (local.get $j) (i32.const 2))))))
            (local.set $j (i32.add (local.get $j) (i32.const 1)))
            (br $mTail)
          )
        )
        (local.set $mean (f32.div (local.get $mean) (local.get $df)))
        (f32.store (i32.add (local.get $meanPtr) (i32.shl (local.get $i) (i32.const 2))) (local.get $mean))
        (local.set $meanV (f32x4.splat (local.get $mean)))

        ;; Variance
        (local.set $acc (f32x4.splat (f32.const 0)))
        (local.set $j (i32.const 0))
        (block $vDone
          (loop $vLoop
            (br_if $vDone (i32.ge_u (local.get $j) (local.get $d4)))
            (local.set $diff (f32x4.sub (v128.load (i32.add (local.get $xRow) (i32.shl (local.get $j) (i32.const 2)))) (local.get $meanV)))
            (local.set $acc (f32x4.add (local.get $acc) (f32x4.mul (local.get $diff) (local.get $diff))))
            (local.set $j (i32.add (local.get $j) (i32.const 4)))
            (br $vLoop)
          )
        )
        (local.set $varSum
          (f32.add
            (f32.add (f32x4.extract_lane 0 (local.get $acc)) (f32x4.extract_lane 1 (local.get $acc)))
            (f32.add (f32x4.extract_lane 2 (local.get $acc)) (f32x4.extract_lane 3 (local.get $acc)))
          )
        )
        (block $vTailDone
          (loop $vTail
            (br_if $vTailDone (i32.ge_u (local.get $j) (local.get $D)))
            (local.set $rstd (f32.sub (f32.load (i32.add (local.get $xRow) (i32.shl (local.get $j) (i32.const 2)))) (local.get $mean)))
            (local.set $varSum (f32.add (local.get $varSum) (f32.mul (local.get $rstd) (local.get $rstd))))
            (local.set $j (i32.add (local.get $j) (i32.const 1)))
            (br $vTail)
          )
        )
        (local.set $rstd (f32.div (f32.const 1) (f32.sqrt (f32.add (f32.div (local.get $varSum) (local.get $df)) (local.get $eps)))))
        (f32.store (i32.add (local.get $rstdPtr) (i32.shl (local.get $i) (i32.const 2))) (local.get $rstd))
        (local.set $rstdV (f32x4.splat (local.get $rstd)))

        ;; Normalize & affine
        (local.set $j (i32.const 0))
        (block $nDone
          (loop $nLoop
            (br_if $nDone (i32.ge_u (local.get $j) (local.get $d4)))
            (local.set $off (i32.shl (local.get $j) (i32.const 2)))
            (local.set $diff (f32x4.mul (f32x4.sub (v128.load (i32.add (local.get $xRow) (local.get $off))) (local.get $meanV)) (local.get $rstdV)))
            (v128.store
              (i32.add (local.get $oRow) (local.get $off))
              (f32x4.add (f32x4.mul (local.get $diff) (v128.load (i32.add (local.get $gPtr) (local.get $off)))) (v128.load (i32.add (local.get $bPtr) (local.get $off))))
            )
            (local.set $j (i32.add (local.get $j) (i32.const 4)))
            (br $nLoop)
          )
        )
        (block $nTailDone
          (loop $nTail
            (br_if $nTailDone (i32.ge_u (local.get $j) (local.get $D)))
            (local.set $off (i32.shl (local.get $j) (i32.const 2)))
            (f32.store
              (i32.add (local.get $oRow) (local.get $off))
              (f32.add
                (f32.mul
                  (f32.mul (f32.sub (f32.load (i32.add (local.get $xRow) (local.get $off))) (local.get $mean)) (local.get $rstd))
                  (f32.load (i32.add (local.get $gPtr) (local.get $off)))
                )
                (f32.load (i32.add (local.get $bPtr) (local.get $off)))
              )
            )
            (local.set $j (i32.add (local.get $j) (i32.const 1)))
            (br $nTail)
          )
        )

        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br $iLoop)
      )
    )
  )

  (func (export "layernorm_bwd_f32")
    (param $dyPtr i32) (param $xPtr i32) (param $gPtr i32)
    (param $meanPtr i32) (param $rstdPtr i32)
    (param $dxPtr i32) (param $dgPtr i32) (param $dbPtr i32)
    (param $mStart i32) (param $mEnd i32) (param $D i32)
    (local $i i32) (local $j i32) (local $d4 i32)
    (local $dyRow i32) (local $xRow i32) (local $dxRow i32) (local $off i32)
    (local $mean f32) (local $rstd f32) (local $invD f32)
    (local $meanV v128) (local $rstdV v128)
    (local $s1V v128) (local $s2V v128) (local $s1 f32) (local $s2 f32)
    (local $dyV v128) (local $xHatV v128) (local $dxHatV v128)
    (local $s1InvV v128) (local $s2InvV v128)
    (local $dyS f32) (local $xHatS f32) (local $dxHatS f32)

    (local.set $d4 (i32.and (local.get $D) (i32.const -4)))
    (local.set $invD (f32.div (f32.const 1.0) (f32.convert_i32_u (local.get $D))))
    (local.set $i (local.get $mStart))
    (block $iDone
      (loop $iLoop
        (br_if $iDone (i32.ge_u (local.get $i) (local.get $mEnd)))
        (local.set $dyRow (i32.add (local.get $dyPtr) (i32.shl (i32.mul (local.get $i) (local.get $D)) (i32.const 2))))
        (local.set $xRow (i32.add (local.get $xPtr) (i32.shl (i32.mul (local.get $i) (local.get $D)) (i32.const 2))))
        (local.set $dxRow (i32.add (local.get $dxPtr) (i32.shl (i32.mul (local.get $i) (local.get $D)) (i32.const 2))))
        (local.set $mean (f32.load (i32.add (local.get $meanPtr) (i32.shl (local.get $i) (i32.const 2)))))
        (local.set $rstd (f32.load (i32.add (local.get $rstdPtr) (i32.shl (local.get $i) (i32.const 2)))))
        (local.set $meanV (f32x4.splat (local.get $mean)))
        (local.set $rstdV (f32x4.splat (local.get $rstd)))

        ;; Pass 1: accumulate dg, db, sum1=sum(dxHat), sum2=sum(dxHat*xHat)
        (local.set $s1V (f32x4.splat (f32.const 0)))
        (local.set $s2V (f32x4.splat (f32.const 0)))
        (local.set $j (i32.const 0))
        (block $p1Done
          (loop $p1Loop
            (br_if $p1Done (i32.ge_u (local.get $j) (local.get $d4)))
            (local.set $off (i32.shl (local.get $j) (i32.const 2)))
            (local.set $dyV (v128.load (i32.add (local.get $dyRow) (local.get $off))))
            (local.set $xHatV (f32x4.mul (f32x4.sub (v128.load (i32.add (local.get $xRow) (local.get $off))) (local.get $meanV)) (local.get $rstdV)))
            (v128.store (i32.add (local.get $dgPtr) (local.get $off))
              (f32x4.add (v128.load (i32.add (local.get $dgPtr) (local.get $off))) (f32x4.mul (local.get $dyV) (local.get $xHatV))))
            (v128.store (i32.add (local.get $dbPtr) (local.get $off))
              (f32x4.add (v128.load (i32.add (local.get $dbPtr) (local.get $off))) (local.get $dyV)))
            (local.set $dxHatV (f32x4.mul (local.get $dyV) (v128.load (i32.add (local.get $gPtr) (local.get $off)))))
            (local.set $s1V (f32x4.add (local.get $s1V) (local.get $dxHatV)))
            (local.set $s2V (f32x4.add (local.get $s2V) (f32x4.mul (local.get $dxHatV) (local.get $xHatV))))
            (local.set $j (i32.add (local.get $j) (i32.const 4)))
            (br $p1Loop)
          )
        )
        (local.set $s1
          (f32.add
            (f32.add (f32x4.extract_lane 0 (local.get $s1V)) (f32x4.extract_lane 1 (local.get $s1V)))
            (f32.add (f32x4.extract_lane 2 (local.get $s1V)) (f32x4.extract_lane 3 (local.get $s1V)))
          )
        )
        (local.set $s2
          (f32.add
            (f32.add (f32x4.extract_lane 0 (local.get $s2V)) (f32x4.extract_lane 1 (local.get $s2V)))
            (f32.add (f32x4.extract_lane 2 (local.get $s2V)) (f32x4.extract_lane 3 (local.get $s2V)))
          )
        )
        (block $p1TailDone
          (loop $p1Tail
            (br_if $p1TailDone (i32.ge_u (local.get $j) (local.get $D)))
            (local.set $off (i32.shl (local.get $j) (i32.const 2)))
            (local.set $dyS (f32.load (i32.add (local.get $dyRow) (local.get $off))))
            (local.set $xHatS (f32.mul (f32.sub (f32.load (i32.add (local.get $xRow) (local.get $off))) (local.get $mean)) (local.get $rstd)))
            (f32.store (i32.add (local.get $dgPtr) (local.get $off))
              (f32.add (f32.load (i32.add (local.get $dgPtr) (local.get $off))) (f32.mul (local.get $dyS) (local.get $xHatS))))
            (f32.store (i32.add (local.get $dbPtr) (local.get $off))
              (f32.add (f32.load (i32.add (local.get $dbPtr) (local.get $off))) (local.get $dyS)))
            (local.set $dxHatS (f32.mul (local.get $dyS) (f32.load (i32.add (local.get $gPtr) (local.get $off)))))
            (local.set $s1 (f32.add (local.get $s1) (local.get $dxHatS)))
            (local.set $s2 (f32.add (local.get $s2) (f32.mul (local.get $dxHatS) (local.get $xHatS))))
            (local.set $j (i32.add (local.get $j) (i32.const 1)))
            (br $p1Tail)
          )
        )

        ;; Pass 2: dx += (dxHat - s1*invD - xHat*s2*invD) * rstd
        (local.set $s1InvV (f32x4.splat (f32.mul (local.get $s1) (local.get $invD))))
        (local.set $s2InvV (f32x4.splat (f32.mul (local.get $s2) (local.get $invD))))
        (local.set $j (i32.const 0))
        (block $p2Done
          (loop $p2Loop
            (br_if $p2Done (i32.ge_u (local.get $j) (local.get $d4)))
            (local.set $off (i32.shl (local.get $j) (i32.const 2)))
            (local.set $xHatV (f32x4.mul (f32x4.sub (v128.load (i32.add (local.get $xRow) (local.get $off))) (local.get $meanV)) (local.get $rstdV)))
            (local.set $dxHatV (f32x4.mul (v128.load (i32.add (local.get $dyRow) (local.get $off))) (v128.load (i32.add (local.get $gPtr) (local.get $off)))))
            (v128.store (i32.add (local.get $dxRow) (local.get $off))
              (f32x4.add
                (v128.load (i32.add (local.get $dxRow) (local.get $off)))
                (f32x4.mul
                  (f32x4.sub (f32x4.sub (local.get $dxHatV) (local.get $s1InvV)) (f32x4.mul (local.get $xHatV) (local.get $s2InvV)))
                  (local.get $rstdV)
                )
              )
            )
            (local.set $j (i32.add (local.get $j) (i32.const 4)))
            (br $p2Loop)
          )
        )
        (block $p2TailDone
          (loop $p2Tail
            (br_if $p2TailDone (i32.ge_u (local.get $j) (local.get $D)))
            (local.set $off (i32.shl (local.get $j) (i32.const 2)))
            (local.set $xHatS (f32.mul (f32.sub (f32.load (i32.add (local.get $xRow) (local.get $off))) (local.get $mean)) (local.get $rstd)))
            (local.set $dxHatS (f32.mul (f32.load (i32.add (local.get $dyRow) (local.get $off))) (f32.load (i32.add (local.get $gPtr) (local.get $off)))))
            (f32.store (i32.add (local.get $dxRow) (local.get $off))
              (f32.add
                (f32.load (i32.add (local.get $dxRow) (local.get $off)))
                (f32.mul
                  (f32.sub
                    (f32.sub (local.get $dxHatS) (f32.mul (local.get $s1) (local.get $invD)))
                    (f32.mul (local.get $xHatS) (f32.mul (local.get $s2) (local.get $invD)))
                  )
                  (local.get $rstd)
                )
              )
            )
            (local.set $j (i32.add (local.get $j) (i32.const 1)))
            (br $p2Tail)
          )
        )

        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br $iLoop)
      )
    )
  )

  ;; -------------------------------------------------------------------------
  ;; 7. tanh-GELU Forward & Backward in WASM
  ;; -------------------------------------------------------------------------
  (func (export "gelu_fwd_f32")
    (param $xPtr i32) (param $outPtr i32) (param $start i32) (param $end i32)
    (local $i i32) (local $off i32) (local $x f32) (local $inner f32)
    (local.set $i (local.get $start))
    (block $done
      (loop $lp
        (br_if $done (i32.ge_u (local.get $i) (local.get $end)))
        (local.set $off (i32.shl (local.get $i) (i32.const 2)))
        (local.set $x (f32.load (i32.add (local.get $xPtr) (local.get $off))))
        (local.set $inner
          (f32.mul (f32.const 0.7978845608028654)
            (f32.add (local.get $x) (f32.mul (f32.const 0.044715) (f32.mul (local.get $x) (f32.mul (local.get $x) (local.get $x)))))))
        (f32.store (i32.add (local.get $outPtr) (local.get $off))
          (f32.mul (f32.mul (f32.const 0.5) (local.get $x)) (f32.add (f32.const 1.0) (call $tanh_f32 (local.get $inner)))))
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br $lp)
      )
    )
  )

  (func (export "gelu_bwd_f32")
    (param $xPtr i32) (param $dOutPtr i32) (param $dXPtr i32) (param $start i32) (param $end i32)
    (local $i i32) (local $off i32) (local $x f32) (local $x2 f32)
    (local $inner f32) (local $t f32) (local $sech2 f32) (local $dInner f32) (local $dGelu f32)
    (local.set $i (local.get $start))
    (block $done
      (loop $lp
        (br_if $done (i32.ge_u (local.get $i) (local.get $end)))
        (local.set $off (i32.shl (local.get $i) (i32.const 2)))
        (local.set $x (f32.load (i32.add (local.get $xPtr) (local.get $off))))
        (local.set $x2 (f32.mul (local.get $x) (local.get $x)))
        (local.set $inner
          (f32.mul (f32.const 0.7978845608028654)
            (f32.add (local.get $x) (f32.mul (f32.const 0.044715) (f32.mul (local.get $x2) (local.get $x))))))
        (local.set $t (call $tanh_f32 (local.get $inner)))
        (local.set $sech2 (f32.sub (f32.const 1.0) (f32.mul (local.get $t) (local.get $t))))
        (local.set $dInner (f32.mul (f32.const 0.7978845608028654) (f32.add (f32.const 1.0) (f32.mul (f32.const 0.134145) (local.get $x2)))))
        (local.set $dGelu
          (f32.add
            (f32.mul (f32.const 0.5) (f32.add (f32.const 1.0) (local.get $t)))
            (f32.mul (f32.mul (f32.const 0.5) (local.get $x)) (f32.mul (local.get $sech2) (local.get $dInner)))
          )
        )
        (f32.store (i32.add (local.get $dXPtr) (local.get $off))
          (f32.mul (f32.load (i32.add (local.get $dOutPtr) (local.get $off))) (local.get $dGelu)))
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br $lp)
      )
    )
  )

  ;; -------------------------------------------------------------------------
  ;; 8. Fused SIMD128 Softmax + Cross-Entropy Loss & dLogits
  ;;    Returns sum of -ln(p_tgt) over m in [mStart, mEnd). Caller multiplies by invM.
  ;; -------------------------------------------------------------------------
  (func (export "softmax_xent_f32")
    (param $logitsPtr i32) (param $targetsPtr i32) (param $dLogitsPtr i32)
    (param $mStart i32) (param $mEnd i32) (param $V i32) (param $invM f32)
    (result f32)
    (local $m i32) (local $v i32) (local $v4 i32)
    (local $lRow i32) (local $dRow i32) (local $off i32)
    (local $maxV v128) (local $maxL f32) (local $sumExp f32) (local $e f32)
    (local $invSum f32) (local $scaleV v128) (local $tgt i32) (local $tgtOff i32)
    (local $totalLoss f32)

    (local.set $v4 (i32.and (local.get $V) (i32.const -4)))
    (local.set $totalLoss (f32.const 0))
    (local.set $m (local.get $mStart))
    (block $mDone
      (loop $mLoop
        (br_if $mDone (i32.ge_u (local.get $m) (local.get $mEnd)))
        (local.set $lRow (i32.add (local.get $logitsPtr) (i32.shl (i32.mul (local.get $m) (local.get $V)) (i32.const 2))))
        (local.set $dRow (i32.add (local.get $dLogitsPtr) (i32.shl (i32.mul (local.get $m) (local.get $V)) (i32.const 2))))

        ;; Pass 1: SIMD128 max over V
        (local.set $maxV (f32x4.splat (f32.const -1e30)))
        (local.set $v (i32.const 0))
        (block $mxDone
          (loop $mxLoop
            (br_if $mxDone (i32.ge_u (local.get $v) (local.get $v4)))
            (local.set $maxV (f32x4.max (local.get $maxV) (v128.load (i32.add (local.get $lRow) (i32.shl (local.get $v) (i32.const 2))))))
            (local.set $v (i32.add (local.get $v) (i32.const 4)))
            (br $mxLoop)
          )
        )
        (local.set $maxL
          (f32.max
            (f32.max (f32x4.extract_lane 0 (local.get $maxV)) (f32x4.extract_lane 1 (local.get $maxV)))
            (f32.max (f32x4.extract_lane 2 (local.get $maxV)) (f32x4.extract_lane 3 (local.get $maxV)))
          )
        )
        (block $mxTailDone
          (loop $mxTail
            (br_if $mxTailDone (i32.ge_u (local.get $v) (local.get $V)))
            (local.set $maxL (f32.max (local.get $maxL) (f32.load (i32.add (local.get $lRow) (i32.shl (local.get $v) (i32.const 2))))))
            (local.set $v (i32.add (local.get $v) (i32.const 1)))
            (br $mxTail)
          )
        )

        ;; Pass 2: exp(logit - maxL) -> dLogits & sumExp
        (local.set $sumExp (f32.const 0))
        (local.set $v (i32.const 0))
        (block $exDone
          (loop $exLoop
            (br_if $exDone (i32.ge_u (local.get $v) (local.get $V)))
            (local.set $off (i32.shl (local.get $v) (i32.const 2)))
            (local.set $e (call $exp_f32 (f32.sub (f32.load (i32.add (local.get $lRow) (local.get $off))) (local.get $maxL))))
            (f32.store (i32.add (local.get $dRow) (local.get $off)) (local.get $e))
            (local.set $sumExp (f32.add (local.get $sumExp) (local.get $e)))
            (local.set $v (i32.add (local.get $v) (i32.const 1)))
            (br $exLoop)
          )
        )

        ;; Loss = ln(sumExp) - (logit[tgt] - maxL) = -ln(p_tgt)
        (local.set $tgt (i32.load (i32.add (local.get $targetsPtr) (i32.shl (local.get $m) (i32.const 2)))))
        (local.set $tgtOff (i32.shl (local.get $tgt) (i32.const 2)))
        (local.set $invSum (f32.div (f32.const 1.0) (local.get $sumExp)))
        (local.set $totalLoss
          (f32.sub (local.get $totalLoss)
            (call $ln_f32 (f32.max (f32.mul (f32.load (i32.add (local.get $dRow) (local.get $tgtOff))) (local.get $invSum)) (f32.const 1e-12)))))

        ;; Pass 3: SIMD128 dLogits *= invSum * invM; dLogits[tgt] -= invM
        (local.set $scaleV (f32x4.splat (f32.mul (local.get $invSum) (local.get $invM))))
        (local.set $v (i32.const 0))
        (block $scDone
          (loop $scLoop
            (br_if $scDone (i32.ge_u (local.get $v) (local.get $v4)))
            (local.set $off (i32.shl (local.get $v) (i32.const 2)))
            (v128.store (i32.add (local.get $dRow) (local.get $off))
              (f32x4.mul (v128.load (i32.add (local.get $dRow) (local.get $off))) (local.get $scaleV)))
            (local.set $v (i32.add (local.get $v) (i32.const 4)))
            (br $scLoop)
          )
        )
        (block $scTailDone
          (loop $scTail
            (br_if $scTailDone (i32.ge_u (local.get $v) (local.get $V)))
            (local.set $off (i32.shl (local.get $v) (i32.const 2)))
            (f32.store (i32.add (local.get $dRow) (local.get $off))
              (f32.mul (f32.load (i32.add (local.get $dRow) (local.get $off))) (f32.mul (local.get $invSum) (local.get $invM))))
            (local.set $v (i32.add (local.get $v) (i32.const 1)))
            (br $scTail)
          )
        )
        (f32.store (i32.add (local.get $dRow) (local.get $tgtOff))
          (f32.sub (f32.load (i32.add (local.get $dRow) (local.get $tgtOff))) (local.get $invM)))

        (local.set $m (i32.add (local.get $m) (i32.const 1)))
        (br $mLoop)
      )
    )
    (local.get $totalLoss)
  )

  ;; -------------------------------------------------------------------------
  ;; 9. Causal Multi-Head Self-Attention Forward (SIMD128 over headDim)
  ;; -------------------------------------------------------------------------
  (func (export "attn_fwd_f32")
    (param $qPtr i32) (param $kPtr i32) (param $vPtr i32)
    (param $awPtr i32) (param $outPtr i32)
    (param $H i32) (param $T i32) (param $D i32) (param $headDim i32) (param $scale f32)
    (param $bStart i32) (param $bEnd i32)
    (local $b i32) (local $h i32) (local $t i32) (local $s i32) (local $d i32) (local $hd4 i32)
    (local $hOff i32) (local $bhBase i32)
    (local $qRow i32) (local $kRow i32) (local $vRow i32) (local $wRow i32) (local $oRow i32)
    (local $acc v128) (local $dot f32) (local $sc f32) (local $maxScore f32) (local $sumExp f32) (local $invSum f32)
    (local $w f32) (local $wV v128) (local $off i32)

    (local.set $hd4 (i32.and (local.get $headDim) (i32.const -4)))
    (local.set $b (local.get $bStart))
    (block $bDone
      (loop $bLoop
        (br_if $bDone (i32.ge_u (local.get $b) (local.get $bEnd)))
        (local.set $h (i32.const 0))
        (block $hDone
          (loop $hLoop
            (br_if $hDone (i32.ge_u (local.get $h) (local.get $H)))
            (local.set $hOff (i32.mul (local.get $h) (local.get $headDim)))
            (local.set $bhBase (i32.mul (i32.add (i32.mul (local.get $b) (local.get $H)) (local.get $h)) (i32.mul (local.get $T) (local.get $T))))
            (local.set $t (i32.const 0))
            (block $tDone
              (loop $tLoop
                (br_if $tDone (i32.ge_u (local.get $t) (local.get $T)))
                (local.set $qRow (i32.add (local.get $qPtr) (i32.shl (i32.add (i32.mul (i32.add (i32.mul (local.get $b) (local.get $T)) (local.get $t)) (local.get $D)) (local.get $hOff)) (i32.const 2))))
                (local.set $oRow (i32.add (local.get $outPtr) (i32.shl (i32.add (i32.mul (i32.add (i32.mul (local.get $b) (local.get $T)) (local.get $t)) (local.get $D)) (local.get $hOff)) (i32.const 2))))
                (local.set $wRow (i32.add (local.get $awPtr) (i32.shl (i32.add (local.get $bhBase) (i32.mul (local.get $t) (local.get $T))) (i32.const 2))))

                ;; Zero output row [0..headDim)
                (local.set $d (i32.const 0))
                (block $zDone
                  (loop $zLp
                    (br_if $zDone (i32.ge_u (local.get $d) (local.get $hd4)))
                    (v128.store (i32.add (local.get $oRow) (i32.shl (local.get $d) (i32.const 2))) (f32x4.splat (f32.const 0)))
                    (local.set $d (i32.add (local.get $d) (i32.const 4)))
                    (br $zLp)
                  )
                )
                (block $zTailDone
                  (loop $zTail
                    (br_if $zTailDone (i32.ge_u (local.get $d) (local.get $headDim)))
                    (f32.store (i32.add (local.get $oRow) (i32.shl (local.get $d) (i32.const 2))) (f32.const 0))
                    (local.set $d (i32.add (local.get $d) (i32.const 1)))
                    (br $zTail)
                  )
                )

                ;; Scores Q[t] . K[s] * scale for s <= t
                (local.set $maxScore (f32.const -1e30))
                (local.set $s (i32.const 0))
                (block $s1Done
                  (loop $s1Loop
                    (br_if $s1Done (i32.gt_u (local.get $s) (local.get $t)))
                    (local.set $kRow (i32.add (local.get $kPtr) (i32.shl (i32.add (i32.mul (i32.add (i32.mul (local.get $b) (local.get $T)) (local.get $s)) (local.get $D)) (local.get $hOff)) (i32.const 2))))
                    (local.set $acc (f32x4.splat (f32.const 0)))
                    (local.set $d (i32.const 0))
                    (block $d1Done
                      (loop $d1Loop
                        (br_if $d1Done (i32.ge_u (local.get $d) (local.get $hd4)))
                        (local.set $off (i32.shl (local.get $d) (i32.const 2)))
                        (local.set $acc (f32x4.add (local.get $acc)
                          (f32x4.mul (v128.load (i32.add (local.get $qRow) (local.get $off))) (v128.load (i32.add (local.get $kRow) (local.get $off))))))
                        (local.set $d (i32.add (local.get $d) (i32.const 4)))
                        (br $d1Loop)
                      )
                    )
                    (local.set $dot
                      (f32.add
                        (f32.add (f32x4.extract_lane 0 (local.get $acc)) (f32x4.extract_lane 1 (local.get $acc)))
                        (f32.add (f32x4.extract_lane 2 (local.get $acc)) (f32x4.extract_lane 3 (local.get $acc)))
                      )
                    )
                    (block $d1TailDone
                      (loop $d1Tail
                        (br_if $d1TailDone (i32.ge_u (local.get $d) (local.get $headDim)))
                        (local.set $off (i32.shl (local.get $d) (i32.const 2)))
                        (local.set $dot (f32.add (local.get $dot) (f32.mul (f32.load (i32.add (local.get $qRow) (local.get $off))) (f32.load (i32.add (local.get $kRow) (local.get $off))))))
                        (local.set $d (i32.add (local.get $d) (i32.const 1)))
                        (br $d1Tail)
                      )
                    )
                    (local.set $sc (f32.mul (local.get $dot) (local.get $scale)))
                    (f32.store (i32.add (local.get $wRow) (i32.shl (local.get $s) (i32.const 2))) (local.get $sc))
                    (local.set $maxScore (f32.max (local.get $maxScore) (local.get $sc)))
                    (local.set $s (i32.add (local.get $s) (i32.const 1)))
                    (br $s1Loop)
                  )
                )

                ;; Softmax exp & sum
                (local.set $sumExp (f32.const 0))
                (local.set $s (i32.const 0))
                (block $s2Done
                  (loop $s2Loop
                    (br_if $s2Done (i32.gt_u (local.get $s) (local.get $t)))
                    (local.set $off (i32.shl (local.get $s) (i32.const 2)))
                    (local.set $w (call $exp_f32 (f32.sub (f32.load (i32.add (local.get $wRow) (local.get $off))) (local.get $maxScore))))
                    (f32.store (i32.add (local.get $wRow) (local.get $off)) (local.get $w))
                    (local.set $sumExp (f32.add (local.get $sumExp) (local.get $w)))
                    (local.set $s (i32.add (local.get $s) (i32.const 1)))
                    (br $s2Loop)
                  )
                )
                (local.set $invSum (f32.div (f32.const 1.0) (local.get $sumExp)))

                ;; Normalize weights & weighted sum of V[s]
                (local.set $s (i32.const 0))
                (block $s3Done
                  (loop $s3Loop
                    (br_if $s3Done (i32.gt_u (local.get $s) (local.get $t)))
                    (local.set $off (i32.shl (local.get $s) (i32.const 2)))
                    (local.set $w (f32.mul (f32.load (i32.add (local.get $wRow) (local.get $off))) (local.get $invSum)))
                    (f32.store (i32.add (local.get $wRow) (local.get $off)) (local.get $w))
                    (local.set $wV (f32x4.splat (local.get $w)))
                    (local.set $vRow (i32.add (local.get $vPtr) (i32.shl (i32.add (i32.mul (i32.add (i32.mul (local.get $b) (local.get $T)) (local.get $s)) (local.get $D)) (local.get $hOff)) (i32.const 2))))
                    (local.set $d (i32.const 0))
                    (block $d2Done
                      (loop $d2Loop
                        (br_if $d2Done (i32.ge_u (local.get $d) (local.get $hd4)))
                        (local.set $off (i32.shl (local.get $d) (i32.const 2)))
                        (v128.store (i32.add (local.get $oRow) (local.get $off))
                          (f32x4.add (v128.load (i32.add (local.get $oRow) (local.get $off)))
                            (f32x4.mul (local.get $wV) (v128.load (i32.add (local.get $vRow) (local.get $off))))))
                        (local.set $d (i32.add (local.get $d) (i32.const 4)))
                        (br $d2Loop)
                      )
                    )
                    (block $d2TailDone
                      (loop $d2Tail
                        (br_if $d2TailDone (i32.ge_u (local.get $d) (local.get $headDim)))
                        (local.set $off (i32.shl (local.get $d) (i32.const 2)))
                        (f32.store (i32.add (local.get $oRow) (local.get $off))
                          (f32.add (f32.load (i32.add (local.get $oRow) (local.get $off)))
                            (f32.mul (local.get $w) (f32.load (i32.add (local.get $vRow) (local.get $off))))))
                        (local.set $d (i32.add (local.get $d) (i32.const 1)))
                        (br $d2Tail)
                      )
                    )
                    (local.set $s (i32.add (local.get $s) (i32.const 1)))
                    (br $s3Loop)
                  )
                )

                ;; Zero upper triangle of attention weights
                (block $s4Done
                  (loop $s4Loop
                    (br_if $s4Done (i32.ge_u (local.get $s) (local.get $T)))
                    (f32.store (i32.add (local.get $wRow) (i32.shl (local.get $s) (i32.const 2))) (f32.const 0))
                    (local.set $s (i32.add (local.get $s) (i32.const 1)))
                    (br $s4Loop)
                  )
                )

                (local.set $t (i32.add (local.get $t) (i32.const 1)))
                (br $tLoop)
              )
            )
            (local.set $h (i32.add (local.get $h) (i32.const 1)))
            (br $hLoop)
          )
        )
        (local.set $b (i32.add (local.get $b) (i32.const 1)))
        (br $bLoop)
      )
    )
  )

  ;; -------------------------------------------------------------------------
  ;; 10. Causal Multi-Head Self-Attention Backward (SIMD128 over headDim)
  ;;     Zeroes dQ, dK, dV for b in [bStart, bEnd) and computes analytical grads.
  ;; -------------------------------------------------------------------------
  (func (export "attn_bwd_f32")
    (param $qPtr i32) (param $kPtr i32) (param $vPtr i32)
    (param $awPtr i32) (param $dOutPtr i32)
    (param $dQPtr i32) (param $dKPtr i32) (param $dVPtr i32)
    (param $H i32) (param $T i32) (param $D i32) (param $headDim i32) (param $scale f32)
    (param $bStart i32) (param $bEnd i32)
    (local $b i32) (local $h i32) (local $t i32) (local $s i32) (local $d i32) (local $hd4 i32)
    (local $hOff i32) (local $bhBase i32) (local $rowIdx i32)
    (local $dOutRow i32) (local $wRow i32) (local $qRow i32) (local $dQRow i32)
    (local $kRow i32) (local $dKRow i32) (local $vRow i32) (local $dVRow i32)
    (local $w f32) (local $wV v128) (local $acc v128) (local $dw f32) (local $dotSum f32)
    (local $dScore f32) (local $dScV v128) (local $off i32) (local $doV v128)
    (local $zStart i32) (local $zEnd i32) (local $z i32)

    ;; Zero dQ, dK, dV for rows [bStart*T*D .. bEnd*T*D)
    (local.set $zStart (i32.mul (i32.mul (local.get $bStart) (local.get $T)) (local.get $D)))
    (local.set $zEnd (i32.mul (i32.mul (local.get $bEnd) (local.get $T)) (local.get $D)))
    (local.set $z (local.get $zStart))
    (block $zDone
      (loop $zLp
        (br_if $zDone (i32.ge_u (local.get $z) (local.get $zEnd)))
        (local.set $off (i32.shl (local.get $z) (i32.const 2)))
        (f32.store (i32.add (local.get $dQPtr) (local.get $off)) (f32.const 0))
        (f32.store (i32.add (local.get $dKPtr) (local.get $off)) (f32.const 0))
        (f32.store (i32.add (local.get $dVPtr) (local.get $off)) (f32.const 0))
        (local.set $z (i32.add (local.get $z) (i32.const 1)))
        (br $zLp)
      )
    )

    (local.set $hd4 (i32.and (local.get $headDim) (i32.const -4)))
    (local.set $b (local.get $bStart))
    (block $bDone
      (loop $bLoop
        (br_if $bDone (i32.ge_u (local.get $b) (local.get $bEnd)))
        (local.set $h (i32.const 0))
        (block $hDone
          (loop $hLoop
            (br_if $hDone (i32.ge_u (local.get $h) (local.get $H)))
            (local.set $hOff (i32.mul (local.get $h) (local.get $headDim)))
            (local.set $bhBase (i32.mul (i32.add (i32.mul (local.get $b) (local.get $H)) (local.get $h)) (i32.mul (local.get $T) (local.get $T))))
            (local.set $t (i32.const 0))
            (block $tDone
              (loop $tLoop
                (br_if $tDone (i32.ge_u (local.get $t) (local.get $T)))
                (local.set $rowIdx (i32.shl (i32.add (i32.mul (i32.add (i32.mul (local.get $b) (local.get $T)) (local.get $t)) (local.get $D)) (local.get $hOff)) (i32.const 2)))
                (local.set $dOutRow (i32.add (local.get $dOutPtr) (local.get $rowIdx)))
                (local.set $qRow (i32.add (local.get $qPtr) (local.get $rowIdx)))
                (local.set $dQRow (i32.add (local.get $dQPtr) (local.get $rowIdx)))
                (local.set $wRow (i32.add (local.get $awPtr) (i32.shl (i32.add (local.get $bhBase) (i32.mul (local.get $t) (local.get $T))) (i32.const 2))))

                ;; Pass 1: dV += w * dOut, dotSum = sum_s w * (dOut . V[s])
                (local.set $dotSum (f32.const 0))
                (local.set $s (i32.const 0))
                (block $s1Done
                  (loop $s1Loop
                    (br_if $s1Done (i32.gt_u (local.get $s) (local.get $t)))
                    (local.set $w (f32.load (i32.add (local.get $wRow) (i32.shl (local.get $s) (i32.const 2)))))
                    (local.set $wV (f32x4.splat (local.get $w)))
                    (local.set $rowIdx (i32.shl (i32.add (i32.mul (i32.add (i32.mul (local.get $b) (local.get $T)) (local.get $s)) (local.get $D)) (local.get $hOff)) (i32.const 2)))
                    (local.set $vRow (i32.add (local.get $vPtr) (local.get $rowIdx)))
                    (local.set $dVRow (i32.add (local.get $dVPtr) (local.get $rowIdx)))

                    (local.set $acc (f32x4.splat (f32.const 0)))
                    (local.set $d (i32.const 0))
                    (block $d1Done
                      (loop $d1Loop
                        (br_if $d1Done (i32.ge_u (local.get $d) (local.get $hd4)))
                        (local.set $off (i32.shl (local.get $d) (i32.const 2)))
                        (local.set $doV (v128.load (i32.add (local.get $dOutRow) (local.get $off))))
                        (local.set $acc (f32x4.add (local.get $acc) (f32x4.mul (local.get $doV) (v128.load (i32.add (local.get $vRow) (local.get $off))))))
                        (v128.store (i32.add (local.get $dVRow) (local.get $off))
                          (f32x4.add (v128.load (i32.add (local.get $dVRow) (local.get $off))) (f32x4.mul (local.get $wV) (local.get $doV))))
                        (local.set $d (i32.add (local.get $d) (i32.const 4)))
                        (br $d1Loop)
                      )
                    )
                    (local.set $dw
                      (f32.add
                        (f32.add (f32x4.extract_lane 0 (local.get $acc)) (f32x4.extract_lane 1 (local.get $acc)))
                        (f32.add (f32x4.extract_lane 2 (local.get $acc)) (f32x4.extract_lane 3 (local.get $acc)))
                      )
                    )
                    (block $d1TailDone
                      (loop $d1Tail
                        (br_if $d1TailDone (i32.ge_u (local.get $d) (local.get $headDim)))
                        (local.set $off (i32.shl (local.get $d) (i32.const 2)))
                        (local.set $dw (f32.add (local.get $dw) (f32.mul (f32.load (i32.add (local.get $dOutRow) (local.get $off))) (f32.load (i32.add (local.get $vRow) (local.get $off))))))
                        (f32.store (i32.add (local.get $dVRow) (local.get $off))
                          (f32.add (f32.load (i32.add (local.get $dVRow) (local.get $off))) (f32.mul (local.get $w) (f32.load (i32.add (local.get $dOutRow) (local.get $off))))))
                        (local.set $d (i32.add (local.get $d) (i32.const 1)))
                        (br $d1Tail)
                      )
                    )
                    (local.set $dotSum (f32.add (local.get $dotSum) (f32.mul (local.get $w) (local.get $dw))))
                    (local.set $s (i32.add (local.get $s) (i32.const 1)))
                    (br $s1Loop)
                  )
                )

                ;; Pass 2: dQ += dScore * K[s], dK += dScore * Q[t]
                (local.set $s (i32.const 0))
                (block $s2Done
                  (loop $s2Loop
                    (br_if $s2Done (i32.gt_u (local.get $s) (local.get $t)))
                    (local.set $w (f32.load (i32.add (local.get $wRow) (i32.shl (local.get $s) (i32.const 2)))))
                    (local.set $rowIdx (i32.shl (i32.add (i32.mul (i32.add (i32.mul (local.get $b) (local.get $T)) (local.get $s)) (local.get $D)) (local.get $hOff)) (i32.const 2)))
                    (local.set $vRow (i32.add (local.get $vPtr) (local.get $rowIdx)))
                    (local.set $kRow (i32.add (local.get $kPtr) (local.get $rowIdx)))
                    (local.set $dKRow (i32.add (local.get $dKPtr) (local.get $rowIdx)))

                    (local.set $acc (f32x4.splat (f32.const 0)))
                    (local.set $d (i32.const 0))
                    (block $d2Done
                      (loop $d2Loop
                        (br_if $d2Done (i32.ge_u (local.get $d) (local.get $hd4)))
                        (local.set $off (i32.shl (local.get $d) (i32.const 2)))
                        (local.set $acc (f32x4.add (local.get $acc)
                          (f32x4.mul (v128.load (i32.add (local.get $dOutRow) (local.get $off))) (v128.load (i32.add (local.get $vRow) (local.get $off))))))
                        (local.set $d (i32.add (local.get $d) (i32.const 4)))
                        (br $d2Loop)
                      )
                    )
                    (local.set $dw
                      (f32.add
                        (f32.add (f32x4.extract_lane 0 (local.get $acc)) (f32x4.extract_lane 1 (local.get $acc)))
                        (f32.add (f32x4.extract_lane 2 (local.get $acc)) (f32x4.extract_lane 3 (local.get $acc)))
                      )
                    )
                    (block $d2TailDone
                      (loop $d2Tail
                        (br_if $d2TailDone (i32.ge_u (local.get $d) (local.get $headDim)))
                        (local.set $off (i32.shl (local.get $d) (i32.const 2)))
                        (local.set $dw (f32.add (local.get $dw) (f32.mul (f32.load (i32.add (local.get $dOutRow) (local.get $off))) (f32.load (i32.add (local.get $vRow) (local.get $off))))))
                        (local.set $d (i32.add (local.get $d) (i32.const 1)))
                        (br $d2Tail)
                      )
                    )

                    (local.set $dScore (f32.mul (f32.mul (local.get $w) (f32.sub (local.get $dw) (local.get $dotSum))) (local.get $scale)))
                    (local.set $dScV (f32x4.splat (local.get $dScore)))
                    (local.set $d (i32.const 0))
                    (block $d3Done
                      (loop $d3Loop
                        (br_if $d3Done (i32.ge_u (local.get $d) (local.get $hd4)))
                        (local.set $off (i32.shl (local.get $d) (i32.const 2)))
                        (v128.store (i32.add (local.get $dQRow) (local.get $off))
                          (f32x4.add (v128.load (i32.add (local.get $dQRow) (local.get $off))) (f32x4.mul (local.get $dScV) (v128.load (i32.add (local.get $kRow) (local.get $off))))))
                        (v128.store (i32.add (local.get $dKRow) (local.get $off))
                          (f32x4.add (v128.load (i32.add (local.get $dKRow) (local.get $off))) (f32x4.mul (local.get $dScV) (v128.load (i32.add (local.get $qRow) (local.get $off))))))
                        (local.set $d (i32.add (local.get $d) (i32.const 4)))
                        (br $d3Loop)
                      )
                    )
                    (block $d3TailDone
                      (loop $d3Tail
                        (br_if $d3TailDone (i32.ge_u (local.get $d) (local.get $headDim)))
                        (local.set $off (i32.shl (local.get $d) (i32.const 2)))
                        (f32.store (i32.add (local.get $dQRow) (local.get $off))
                          (f32.add (f32.load (i32.add (local.get $dQRow) (local.get $off))) (f32.mul (local.get $dScore) (f32.load (i32.add (local.get $kRow) (local.get $off))))))
                        (f32.store (i32.add (local.get $dKRow) (local.get $off))
                          (f32.add (f32.load (i32.add (local.get $dKRow) (local.get $off))) (f32.mul (local.get $dScore) (f32.load (i32.add (local.get $qRow) (local.get $off))))))
                        (local.set $d (i32.add (local.get $d) (i32.const 1)))
                        (br $d3Tail)
                      )
                    )

                    (local.set $s (i32.add (local.get $s) (i32.const 1)))
                    (br $s2Loop)
                  )
                )

                (local.set $t (i32.add (local.get $t) (i32.const 1)))
                (br $tLoop)
              )
            )
            (local.set $h (i32.add (local.get $h) (i32.const 1)))
            (br $hLoop)
          )
        )
        (local.set $b (i32.add (local.get $b) (i32.const 1)))
        (br $bLoop)
      )
    )
  )

  ;; -------------------------------------------------------------------------
  ;; 11. SIMD128 L2 Grad Norm Squared on [start, end)
  ;; -------------------------------------------------------------------------
  (func (export "grad_norm_sq_f32")
    (param $gPtr i32) (param $start i32) (param $end i32) (result f32)
    (local $i i32) (local $end4 i32) (local $acc v128) (local $v v128) (local $sum f32) (local $x f32)
    (local.set $i (local.get $start))
    (local.set $end4 (i32.sub (local.get $end) (i32.and (i32.sub (local.get $end) (local.get $start)) (i32.const 3))))
    (local.set $acc (f32x4.splat (f32.const 0)))
    (block $done
      (loop $lp
        (br_if $done (i32.ge_u (local.get $i) (local.get $end4)))
        (local.set $v (v128.load (i32.add (local.get $gPtr) (i32.shl (local.get $i) (i32.const 2)))))
        (local.set $acc (f32x4.add (local.get $acc) (f32x4.mul (local.get $v) (local.get $v))))
        (local.set $i (i32.add (local.get $i) (i32.const 4)))
        (br $lp)
      )
    )
    (local.set $sum
      (f32.add
        (f32.add (f32x4.extract_lane 0 (local.get $acc)) (f32x4.extract_lane 1 (local.get $acc)))
        (f32.add (f32x4.extract_lane 2 (local.get $acc)) (f32x4.extract_lane 3 (local.get $acc)))
      )
    )
    (block $tDone
      (loop $tLp
        (br_if $tDone (i32.ge_u (local.get $i) (local.get $end)))
        (local.set $x (f32.load (i32.add (local.get $gPtr) (i32.shl (local.get $i) (i32.const 2)))))
        (local.set $sum (f32.add (local.get $sum) (f32.mul (local.get $x) (local.get $x))))
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br $tLp)
      )
    )
    (local.get $sum)
  )

  ;; -------------------------------------------------------------------------
  ;; 12. Fused SIMD128 AdamW Update on [start, end)
  ;; -------------------------------------------------------------------------
  (func (export "adamw_step_f32")
    (param $pPtr i32) (param $gPtr i32) (param $mPtr i32) (param $vPtr i32) (param $decayMaskPtr i32)
    (param $start i32) (param $end i32)
    (param $lr f32) (param $beta1 f32) (param $beta2 f32) (param $eps f32)
    (param $wd f32) (param $clipScale f32) (param $bc1 f32) (param $bc2 f32)
    (local $i i32) (local $end4 i32) (local $off i32)
    (local $b1V v128) (local $omB1V v128) (local $b2V v128) (local $omB2V v128)
    (local $clipV v128) (local $bc1V v128) (local $bc2V v128) (local $epsV v128)
    (local $lrV v128) (local $lrWdV v128)
    (local $g v128) (local $m v128) (local $v v128) (local $p v128) (local $dm v128)
    (local $mHat v128) (local $vHat v128)
    (local $gs f32) (local $ms f32) (local $vs f32) (local $ps f32) (local $dms f32)

    (local.set $i (local.get $start))
    (local.set $end4 (i32.sub (local.get $end) (i32.and (i32.sub (local.get $end) (local.get $start)) (i32.const 3))))
    (local.set $b1V (f32x4.splat (local.get $beta1)))
    (local.set $omB1V (f32x4.splat (f32.sub (f32.const 1) (local.get $beta1))))
    (local.set $b2V (f32x4.splat (local.get $beta2)))
    (local.set $omB2V (f32x4.splat (f32.sub (f32.const 1) (local.get $beta2))))
    (local.set $clipV (f32x4.splat (local.get $clipScale)))
    (local.set $bc1V (f32x4.splat (local.get $bc1)))
    (local.set $bc2V (f32x4.splat (local.get $bc2)))
    (local.set $epsV (f32x4.splat (local.get $eps)))
    (local.set $lrV (f32x4.splat (local.get $lr)))
    (local.set $lrWdV (f32x4.splat (f32.mul (local.get $lr) (local.get $wd))))

    (block $done
      (loop $lp
        (br_if $done (i32.ge_u (local.get $i) (local.get $end4)))
        (local.set $off (i32.shl (local.get $i) (i32.const 2)))
        (local.set $g (f32x4.mul (v128.load (i32.add (local.get $gPtr) (local.get $off))) (local.get $clipV)))
        (local.set $m (f32x4.add (f32x4.mul (local.get $b1V) (v128.load (i32.add (local.get $mPtr) (local.get $off)))) (f32x4.mul (local.get $omB1V) (local.get $g))))
        (local.set $v (f32x4.add (f32x4.mul (local.get $b2V) (v128.load (i32.add (local.get $vPtr) (local.get $off)))) (f32x4.mul (local.get $omB2V) (f32x4.mul (local.get $g) (local.get $g)))))
        (v128.store (i32.add (local.get $mPtr) (local.get $off)) (local.get $m))
        (v128.store (i32.add (local.get $vPtr) (local.get $off)) (local.get $v))

        (local.set $mHat (f32x4.div (local.get $m) (local.get $bc1V)))
        (local.set $vHat (f32x4.div (local.get $v) (local.get $bc2V)))
        (local.set $p (v128.load (i32.add (local.get $pPtr) (local.get $off))))
        (local.set $dm (v128.load (i32.add (local.get $decayMaskPtr) (local.get $off))))
        (local.set $p
          (f32x4.sub
            (f32x4.sub (local.get $p) (f32x4.mul (f32x4.mul (local.get $lrWdV) (local.get $dm)) (local.get $p)))
            (f32x4.mul (local.get $lrV) (f32x4.div (local.get $mHat) (f32x4.add (f32x4.sqrt (local.get $vHat)) (local.get $epsV))))
          )
        )
        (v128.store (i32.add (local.get $pPtr) (local.get $off)) (local.get $p))
        (local.set $i (i32.add (local.get $i) (i32.const 4)))
        (br $lp)
      )
    )
    (block $tDone
      (loop $tLp
        (br_if $tDone (i32.ge_u (local.get $i) (local.get $end)))
        (local.set $off (i32.shl (local.get $i) (i32.const 2)))
        (local.set $gs (f32.mul (f32.load (i32.add (local.get $gPtr) (local.get $off))) (local.get $clipScale)))
        (local.set $ms (f32.add (f32.mul (local.get $beta1) (f32.load (i32.add (local.get $mPtr) (local.get $off)))) (f32.mul (f32.sub (f32.const 1) (local.get $beta1)) (local.get $gs))))
        (local.set $vs (f32.add (f32.mul (local.get $beta2) (f32.load (i32.add (local.get $vPtr) (local.get $off)))) (f32.mul (f32.sub (f32.const 1) (local.get $beta2)) (f32.mul (local.get $gs) (local.get $gs)))))
        (f32.store (i32.add (local.get $mPtr) (local.get $off)) (local.get $ms))
        (f32.store (i32.add (local.get $vPtr) (local.get $off)) (local.get $vs))
        (local.set $ps (f32.load (i32.add (local.get $pPtr) (local.get $off))))
        (local.set $dms (f32.load (i32.add (local.get $decayMaskPtr) (local.get $off))))
        (local.set $ps
          (f32.sub
            (f32.sub (local.get $ps) (f32.mul (f32.mul (f32.mul (local.get $lr) (local.get $wd)) (local.get $dms)) (local.get $ps)))
            (f32.mul (local.get $lr) (f32.div (f32.div (local.get $ms) (local.get $bc1)) (f32.add (f32.sqrt (f32.div (local.get $vs) (local.get $bc2))) (local.get $eps))))
          )
        )
        (f32.store (i32.add (local.get $pPtr) (local.get $off)) (local.get $ps))
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br $tLp)
      )
    )
  )
)
