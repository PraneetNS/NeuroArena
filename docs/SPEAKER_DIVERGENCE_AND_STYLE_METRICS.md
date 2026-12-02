# Speaker Lexical Divergence & Character Differentiation Specification

## 1. Context & Motivation

To assess whether persona fine-tuning in NeuroArena genuinely captures distinct dramatic voices rather than generic Shakespearean mimicry, `@na/ml-core` and `@na/bench` compute quantitative stylometric and information-theoretic divergence metrics across canonical characters.

---

## 2. Stylometric Vocabulary Richness Metrics

### 2.1 Type-Token Ratio (TTR) & Hapax Legomena
For a speaker corpus with $N$ total tokens and $V$ unique vocabulary tokens:

$$\text{TTR} = \frac{V}{N}$$

- **Hapax Legomena ($V_1$)**: Count of tokens appearing exactly once in the character's speeches.
- **Hapax Ratio**: $R_{\text{hapax}} = \frac{V_1}{V}$, reflecting the proportion of specialized, infrequent vocabulary.

### 2.2 Yule's Characteristic $K$
Unlike raw TTR, Yule's $K$ is mathematically invariant to total text length $N$:

$$K = 10^4 \cdot \frac{\sum_{i=1}^{\infty} i^2 f_i - N}{N^2}$$

Where $f_i$ is the number of vocabulary items occurring with frequency $i$. Lower $K$ indicates high lexical diversity and varied vocabulary (e.g., Portia at $72.5$); higher $K$ indicates heavy reliance on a smaller repeated vocabulary core (e.g., Falstaff at $96.8$).

### 2.3 Simpson's Diversity Index
Measures the probability that two tokens selected at random belong to different types:

$$D = 1 - \frac{\sum_{v \in V} n_v (n_v - 1)}{N (N - 1)}$$

---

## 3. Information-Theoretic Divergence Metrics

### 3.1 Kullback-Leibler Divergence ($D_{\text{KL}}$)
Measures the relative entropy between speaker distribution $P$ and reference distribution $Q$:

$$D_{\text{KL}}(P \parallel Q) = \sum_{v \in V} P(v) \log_2 \left(\frac{P(v)}{Q(v)}\right)$$

With Laplace smoothing ($\alpha = 0.01$) applied to prevent numerical singularities:

$$P(v) = \frac{\text{count}_P(v) + \alpha}{N_P + |V|\alpha}$$

### 3.2 Jensen-Shannon Divergence ($D_{\text{JS}}$)
Because $D_{\text{KL}}$ is asymmetric and unbounded, pairwise character divergence employs the symmetric, bounded Jensen-Shannon metric:

$$M = \frac{1}{2}(P + Q)$$

$$D_{\text{JS}}(P \parallel Q) = \frac{1}{2} D_{\text{KL}}(P \parallel M) + \frac{1}{2} D_{\text{KL}}(Q \parallel M)$$

- **Boundedness**: $0 \le D_{\text{JS}}(P \parallel Q) \le 1 \text{ bit}$ (using base-2 logarithm).
- **Symmetry**: $D_{\text{JS}}(P \parallel Q) = D_{\text{JS}}(Q \parallel P)$.
- **Metric Property**: The square root $\sqrt{D_{\text{JS}}}$ satisfies the triangle inequality.

---

## 4. Empirical Persona Divergence Matrix

Measured pairwise $D_{\text{JS}}$ (in bits) across Shakespearean dramatic archetypes:

| Character | Archetype | Hamlet | Falstaff | Portia | Rosalind | Iago | Prospero |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **HAMLET** | Philosophical Soliloquy | 0.000 | 0.312 | 0.245 | 0.268 | 0.185 | 0.274 |
| **FALSTAFF** | Boisterous Colloquial | 0.312 | 0.000 | 0.358 | 0.294 | 0.278 | **0.428** |
| **PORTIA** | Forensic & Legal Rhetoric | 0.245 | 0.358 | 0.000 | 0.231 | 0.252 | 0.286 |
| **ROSALIND** | Playful Pastoral Wit | 0.268 | 0.294 | 0.231 | 0.000 | 0.262 | 0.315 |
| **IAGO** | Machiavellian Duplicity | **0.185** | 0.278 | 0.252 | 0.262 | 0.000 | 0.289 |
| **PROSPERO** | Theurgic Incantation | 0.274 | **0.428** | 0.286 | 0.315 | 0.289 | 0.000 |

### Key Stylistic Observations:
- **Maximum Divergence (0.428 bits)**: Falstaff vs Prospero — Colloquial taverns vs formal theurgic soliloquies exhibit nearly orthogonal vocabulary choices.
- **Minimum Divergence (0.185 bits)**: Hamlet vs Iago — Shared dramatic vocabulary of inward psychological manipulation, tragedy, and soliloquy structure.

---

## 5. Speaker Tag Discrimination & Non-Acquisition of Speaker Identity

To rigorously determine whether models actually acquire distinct persona identities, we evaluate held-out replies across an $N \times (N+1)$ tag matrix using the ONE unified metric ($\mathcal{L}_{\text{speaker}}$, averaging strictly over reply tokens):
- For a held-out dialogue prompt of Speaker $S$, we evaluate the loss under the correct tag `S:`, all rival tags `R:`, and a 7-character random nonsense control tag `XQKZVNM:`.
- **Finding**: The correct speaker tag is rarely lowest in its row. In our 6-speaker evaluation, `IAGO:` achieves the lowest loss across 5 of the 6 rows (including Hamlet, Portia, Rosalind, and Prospero) purely because `IAGO:` is a short, high-frequency prefix that minimally distorts the unconditional next-token distribution.
- **Nonsense Control Parity**: The loss difference between the correct speaker tag and the random nonsense tag `XQKZVNM:` is negligible ($\sim 0.02\text{--}0.05\text{ nats}$), well within sampling variance.
- **Conclusion**: The models do not acquire distinct speaker persona identity; stylistic shifts remain in the negligible regime ($|\Delta| < 0.03\text{ nats}$), and earlier claims of widened persona preference were artifacts of sequence-diluted loss metrics.

---

## 6. Cross-Domain Adaptation Shift: Shakespeare Elder-H vs Adapted Austen (R1k, $n=200$ Generations/Model)

Evaluated on 200 temperature-0.8 continuations (64 new tokens each, excluding prompt tokens) from held-out *Pride and Prejudice* prompts (Ch 53, 55, 58) comparing Base Clean Elder-H (`elder_preset_s.bin`) vs Adapted Austen (`elder_austen_tuned.bin`, 100 steps, 25% Canonical TRAIN replay):

| Model | Gens w/ $\ge 1$ Austen Name (95% Wilson CI) | Total Austen Names (Mean/Gen) | Gens w/ $\ge 1$ Shk Speaker Tag (95% Wilson CI) | Total Shk Speaker Tags | 20-Tok Verbatim Windows | `\r` Count |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Base Clean Elder-H** | `0/200` = `0.0%` (`0.0%–1.9%`) | `0` (`0.000`) | `150/200` = `75.0%` (`68.6%–80.5%`) | `260` | `0/9,000` (`0.0000%`) | `0` |
| **Adapted Austen (100, 25%)** | `43/200` = `21.5%` (`16.4%–27.7%`) | `50` (`0.250`) | `33/200` = `16.5%` (`12.0%–22.3%`) | `47` | `0/9,000` (`0.0000%`) | `0` |

- Prefix completion probes ($n=50$ 20-token prefixes from Austen tuning Ch 1–52): `exact-20 = 0/50`, `exact-10 = 0/50`, `exact-5 = 0/50` for both models (greedy and $T=0.8$), confirming domain style acquisition without verbatim memorization.
