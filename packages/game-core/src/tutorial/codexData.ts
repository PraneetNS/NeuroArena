/**
 * Codex v1 Data Definitions.
 * 8 foundational concepts unlocked during progression:
 * - token
 * - vocabulary
 * - dataset
 * - validation_split
 * - loss
 * - learning_rate
 * - overfitting
 * - baseline
 */

export type CodexConceptId =
  | 'token'
  | 'vocabulary'
  | 'dataset'
  | 'validation_split'
  | 'sealed_test_set'
  | 'train_val_leakage'
  | 'tuning_on_validation'
  | 'loss'
  | 'learning_rate'
  | 'overfitting'
  | 'baseline'
  | 'attention'
  | 'embedding'
  | 'residual_stream'
  | 'logit_lens'
  | 'sampling'
  | 'temperature'
  | 'top_k_top_p'
  | 'min_p'
  | 'next_token_distribution'
  | 'fine_tuning'
  | 'lora'
  | 'replay_buffer'
  | 'catastrophic_forgetting'
  | 'domain_shift'
  | 'ngram'
  | 'context'
  | 'sparsity'
  | 'smoothing_backoff'
  | 'perplexity'
  | 'why_neural_nets_generalize'
  | 'color_language';

export interface CodexEntryDef {
  id: CodexConceptId;
  title: string;
  category: string;
  unlockedAtStep: string;
  paragraphs: [string, string, ...string[]];
  formulaPlain: string;
  widgetType:
    | 'token_splitter'
    | 'lr_ball_curve'
    | 'loss_calculator'
    | 'vocab_slider'
    | 'split_slider'
    | 'sealed_test_widget'
    | 'leakage_widget'
    | 'tuning_on_val_widget'
    | 'overfit_curve'
    | 'baseline_bars'
    | 'attention_matrix'
    | 'embedding_space'
    | 'residual_norm'
    | 'logit_lens_viewer'
    | 'sampling_widget'
    | 'temperature_widget'
    | 'top_kp_widget'
    | 'min_p_widget'
    | 'next_token_dist_widget'
    | 'fine_tuning_widget'
    | 'lora_widget'
    | 'replay_widget'
    | 'forgetting_widget'
    | 'domain_shift_widget'
    | 'ngram_widget'
    | 'context_widget'
    | 'sparsity_widget'
    | 'smoothing_widget'
    | 'perplexity_widget'
    | 'generalization_widget';
}

export const CODEX_ENTRIES: Record<CodexConceptId, CodexEntryDef> = {
  token: {
    id: 'token',
    title: 'The Token',
    category: 'Foundations // Representations',
    unlockedAtStep: 'tokenizer_demo',
    paragraphs: [
      'Neural networks do not perceive ink or characters. Before text enters a model, byte sequences are grouped into numbered integers called tokens. Common words become a single token, while rare or foreign words fragment into smaller constituent subwords.',
      'In modern BPE (bpe1024-v2), a single leading space attaches directly to the following word or punctuation piece (e.g., " the" instead of " " followed by "the"). This prevents whitespace from consuming isolated tokens, expanding effective context length to 2.338 characters per token.'
    ],
    formulaPlain: 'Token ID = Vocabulary_Index(Leading_Space_Subword)',
    widgetType: 'token_splitter'
  },

  vocabulary: {
    id: 'vocabulary',
    title: 'The Vocabulary Table',
    category: 'Architecture // Embeddings',
    unlockedAtStep: 'tokenizer_demo',
    paragraphs: [
      'The vocabulary is the finite dictionary of tokens recognized by the model. Each token corresponds to a learned vector of weights in the embedding table, projecting discrete indices into continuous high-dimensional space.',
      'Selecting vocabulary capacity is a vital balance. A larger vocabulary requires more memory and slows down final output projection, but allows the model to process paragraphs in fewer autoregressive steps.'
    ],
    formulaPlain: 'Embedding_Table_Size = Vocabulary_Size × Hidden_Dimension',
    widgetType: 'vocab_slider'
  },

  dataset: {
    id: 'dataset',
    title: 'The Training Corpus',
    category: 'Data Pipeline // Ingestion',
    unlockedAtStep: 'first_harvest',
    paragraphs: [
      'An autoregressive language model is a reflection of the distribution it consumed. The breadth, cleanliness, and factual density of the raw dataset define its capabilities, stylistic habits, and reasoning ceilings.',
      'Feeding low-quality boilerplate or noisy HTML scrapings teaches the model to hallucinate and waste capacity predicting repetitive patterns. Clean data consistently outperforms sheer volume.'
    ],
    formulaPlain: 'Token_Count = Characters_Total / Characters_Per_Token',
    widgetType: 'split_slider'
  },

  validation_split: {
    id: 'validation_split',
    title: 'Validation Set',
    category: 'Measurement // Generalization',
    unlockedAtStep: 'tutorial_cache_sweep',
    paragraphs: [
      'A model cannot be judged on the exact sequences it trained on. The validation set (General VAL: 4 complete Shakespeare plays never exposed to gradient updates) measures how well weights generalize during development.',
      'Tracking validation loss alongside training loss across your own runs reveals when the model stops learning general grammar and starts memorizing your finite vault.'
    ],
    formulaPlain: 'Generalization_Gap = Val_Loss - Train_Loss',
    widgetType: 'split_slider'
  },

  sealed_test_set: {
    id: 'sealed_test_set',
    title: 'Sealed Test Set',
    category: 'Measurement // Generalization',
    unlockedAtStep: 'workbench_train_scout',
    paragraphs: [
      'The Sealed Test Set consists of 3 complete Shakespeare plays (one tragedy, one comedy, one history: Hamlet, Henry IV Part 1, and The Two Gentlemen of Verona) removed from the world page generator and stored as a hashed asset loaded only when you Request the Verdict.',
      'Verdicts are rationed (1 per completed run, 5 per Vault tier) and never reveal test tokens or text, preserving an uncontaminated final judge. Because the shipped Elder-H checkpoint was pretrained on all 40 Canonical TRAIN works (including these 3 plays), Elder-H is never scored on the Sealed Test set.'
    ],
    formulaPlain: 'Verdict_Gap = Sealed_Test_Loss(Best_Ckpt) - General_VAL_Loss(Best_Ckpt)',
    widgetType: 'sealed_test_widget'
  },

  train_val_leakage: {
    id: 'train_val_leakage',
    title: 'Train / Validation Leakage',
    category: 'Diagnostics // Failure Modes',
    unlockedAtStep: 'workbench_train_scout',
    paragraphs: [
      'Data leakage happens when validation sequences contaminate the training corpus—for example, harvesting Archive test pages in the Fen that look identical to clean verse under text-quality Lens signals.',
      'Leaked pages make General VAL drop sharply while the Sealed Test set barely moves, exposing that the model memorized evaluation targets rather than improving genuine generalization. Autopsy reveals the leaked pages so you can purge them and retrain.',
      'The 27,769-token unseen units probe uses The Merchant of Venice Act IV, Othello Act V, and The Tempest Act V. It has 0 of 27,754 16-gram matches against the Sealed Test set and against General VAL, and the two 200-page test vaults excluded it. These acts appear in the broader canonical Shakespeare training corpus, so the probe is held out only from those test vaults. An earlier probe that also included Hamlet Act V was retracted: Hamlet is one of the three sealed plays, and that version matched the Sealed Test on 33.7% of its 16-grams.'
    ],
    formulaPlain: 'Leakage_Signature: ΔVal_Loss ≪ 0  while  ΔSealed_Test_Loss ≈ 0',
    widgetType: 'leakage_widget'
  },

  tuning_on_validation: {
    id: 'tuning_on_validation',
    title: 'Tuning on Validation',
    category: 'Measurement // Generalization',
    unlockedAtStep: 'workbench_train_scout',
    paragraphs: [
      'Even without literal data leakage, repeatedly picking hyperparameters, stopping steps, or data filters to minimize the same validation set leaks information through selection.',
      'Over many iterations, General VAL loss can drift downward faster than Sealed Test loss, widening the Test − Val gap. Rationing Verdicts forces disciplined hypothesis testing rather than hill-climbing on the test judge.',
      'Across ten clean-vault Scout runs, the average loss on a separate 42,911-token excerpt from The Winter’s Tale was 0.0798 nats per token above the sealed score when each group had one candidate. This is the baseline difference between the evaluation sets. Choosing by the lowest sealed loss added 0.0130 nats per token to that gap for groups of three (95% run-bootstrap interval −0.0055 to +0.0310) and 0.0176 for groups of five (−0.0064 to +0.0382). Both intervals include zero.'
    ],
    formulaPlain: 'Selection_Overfit = (Sealed_Test_Loss - Best_Val_Loss) across iterative runs',
    widgetType: 'tuning_on_val_widget'
  },

  loss: {
    id: 'loss',
    title: 'Cross-Entropy Loss',
    category: 'Optimization // Metrics',
    unlockedAtStep: 'first_run',
    paragraphs: [
      'Loss measures how surprised the model was by what actually came next. If the model assigned high probability to the true next token, loss approaches zero. If it was confident in the wrong word, loss penalizes heavily.',
      'Cross-entropy loss directly reflects negative log likelihood. Minimizing loss forces the output probability distribution to align tightly with real world language distributions.'
    ],
    formulaPlain: 'Loss = -ln(Probability_Assigned_To_Target_Token)',
    widgetType: 'loss_calculator'
  },

  learning_rate: {
    id: 'learning_rate',
    title: 'Learning Rate & Schedules',
    category: 'Optimization // Dynamics',
    unlockedAtStep: 'camp_watch',
    paragraphs: [
      'The learning rate determines the stride length taken down the loss landscape along calculated gradients. Too small a stride leaves the model frozen in place; too large a stride catapults the weights into numerical overflow.',
      'Scale-Invariance & Gradient Clipping in Adam: A common misconception is that gradient norm clipping will tame an excessively large learning rate under adaptive optimizers like Adam. In reality, Adam updates each coordinate by η · m̂ / (√v̂ + ε). When gradient clipping scales all gradients down by a factor α = C / ||g|| < 1, both the first moment estimate m̂ and the second moment root √v̂ scale proportionally by α after a few steps. The scale factor α cancels out in the numerator and denominator: (α g) / (α |g|) = sign(g). Thus, Adam’s effective per-coordinate update step remains approximately ±η regardless of gradient magnitude. While gradient clipping prevents numerical overflow in the float accumulators, it cannot stop an optimizer with excessive η from taking catastrophic strides across the loss landscape.'
    ],
    formulaPlain: 'Adam_Coordinate_Step ≈ -η × sign(Gradient) [Scale-Invariant to Clipping]',
    widgetType: 'lr_ball_curve'
  },

  overfitting: {
    id: 'overfitting',
    title: 'Overfitting & Generalization Failure',
    category: 'Diagnostics // Failure Modes',
    unlockedAtStep: 'model_ready',
    paragraphs: [
      'Evaluation of training dynamics tracks the gap between training loss and held-out validation loss. When capacity is exceeded or training runs for too many iterations on limited text, the network begins memorizing surface tokens rather than learning general grammatical rules.',
      'In empirical domain adaptation sweeps, four quantitative thresholds categorize performance: "improved" (target held-out loss drops by at least 0.10 nats), "negligible" (|change| under 0.03 nats), "overfitting" (target held-out loss begins climbing after reaching a global minimum), and "catastrophic forgetting" (pretraining validation loss rises by more than 0.10 nats).'
    ],
    formulaPlain: 'Generalization_Gap = Loss_HeldOut(Weights) - Loss_Train(Weights)',
    widgetType: 'overfit_curve'
  },

  baseline: {
    id: 'baseline',
    title: 'Statistical Baselines',
    category: 'Evaluation // Benchmarks',
    unlockedAtStep: 'evaluator_inspection',
    paragraphs: [
      'A loss value is meaningless without reference points. Uniform random guessing on a 1,024-token vocabulary yields ln(1024) ≈ 6.931 (PPL 1024.0). An empirical unigram frequency baseline yields 5.758 (2.492 / char, PPL 316.8).',
      'Surpassing the unigram baseline proves the model learned which words are common, not how they fit together. In Region 1, the player’s Scout faces the bigram baseline from their own vault, with the trigram as the harder target.'
    ],
    formulaPlain: 'Tutorial_Gate: Val_Loss < 5.758 nats (Unigram PPL 316.8)',
    widgetType: 'baseline_bars'
  },

  attention: {
    id: 'attention',
    title: 'Self-Attention Mechanism',
    category: 'Architecture // Routing',
    unlockedAtStep: 'observatory_unlocked',
    paragraphs: [
      'Self-attention allows tokens to communicate dynamically across distance. For every position, queries ask questions, keys publish addresses, and values provide information. Dot products between queries and keys dictate how much focus each token directs toward its predecessors.',
      'In multi-head attention, distinct heads specialize across context ranges. In the current clean canonical Elder-H (split shakespeare-4play-v2, evaluated over 200 random General VAL windows, T=128), 6 of 16 heads pass the strict local-window threshold (>=0.60 mass, >=2x causal chance): L0H2 (0.877), L0H3 (0.804), L2H0 (0.723), L2H1 (0.651), L2H3 (0.773), and L3H3 (0.663). Within that group, L0H2 (prev=0.388, 11.1x chance) and L0H3 (prev=0.369, 10.6x chance) carry the previous-token leaning label (>=0.30 mass & >=8x causal chance 0.035). Zero heads reach the strict previous-token head threshold (>=0.40) or first-token sink threshold (>=0.30); the remaining 10 heads carry no clear pattern label.'
    ],
    formulaPlain: 'Attention(Q, K, V) = softmax(Q K^T / sqrt(d_k)) V',
    widgetType: 'attention_matrix'
  },

  embedding: {
    id: 'embedding',
    title: 'Vector Space & Semantics',
    category: 'Foundations // Geometry',
    unlockedAtStep: 'observatory_unlocked',
    paragraphs: [
      'Tokens reside as geometric points in high-dimensional continuous space. As training proceeds, words with similar grammatical roles and semantic meanings naturally cluster together through gradient attraction.',
      'Dimensionality reduction via Principal Component Analysis (PCA) unmasks this learned manifold, revealing structured axes distinguishing nouns, punctuation, syntax, and dramatic characters.'
    ],
    formulaPlain: 'Token_Vector = tokEmb[id] + posEmb[pos]',
    widgetType: 'embedding_space'
  },

  residual_stream: {
    id: 'residual_stream',
    title: 'The Residual Stream',
    category: 'Architecture // Highway',
    unlockedAtStep: 'observatory_unlocked',
    paragraphs: [
      'The residual stream is the central communication highway running uninterrupted from the first layer to the last. Instead of overwriting representations, each attention and MLP sublayer writes additive delta updates directly into the stream.',
      'Because the identity path preserves earlier information, gradients flow cleanly without vanishing. As depth increases, the L2 norm of the residual vector systematically grows as features accumulate.'
    ],
    formulaPlain: 'x_{l+1} = x_l + Sublayer(LN(x_l))',
    widgetType: 'residual_norm'
  },

  logit_lens: {
    id: 'logit_lens',
    title: 'The Logit Lens',
    category: 'Mechanistic // Interpretability',
    unlockedAtStep: 'observatory_unlocked',
    paragraphs: [
      'What is a transformer thinking mid-computation? The Logit Lens probes the intermediate residual stream at any layer by passing it through the final LayerNorm and tied unembedding head, decoding virtual predictions early.',
      'Early layers focus on unigram token frequencies and surface grammar. As information traverses through deeper layers, predictions progressively sharpen into context-specific words, revealing where cognition crystallizes.'
    ],
    formulaPlain: 'Intermediate_Prediction = softmax( LN_f( x_l ) @ tokEmb^T )',
    widgetType: 'logit_lens_viewer'
  },

  sampling: {
    id: 'sampling',
    title: 'Autoregressive Sampling & KV-Cache',
    category: 'Inference // Stochasticity',
    unlockedAtStep: 'oracle_unlocked',
    paragraphs: [
      'Autoregressive generation does not produce complete sentences at once; it rolls a die iteratively, token by token. At every step, the model computes a categorical probability distribution over the vocabulary, samples one token according to this distribution, appends it to the context, and repeats.',
      'Deterministic greedy decoding falls into repetitive loops, while stochastic sampling breathes life into the text. KV-Cache Speedup: While KV-caching keeps decode time flat (~3.05 ms/token, >320 tok/s on Preset S and M), on tiny models like Scout (446,304 parameters, d_model=96) the cache yields ~1.0x speedup because GPU arithmetic (<0.5 ms) is so lightweight that driver submission and staging buffer readbacks dominate execution time.'
    ],
    formulaPlain: 'x_{t+1} ~ Categorical( softmax( z_t ) ) ; KV_Pos = t',
    widgetType: 'sampling_widget'
  },

  temperature: {
    id: 'temperature',
    title: 'Sampling Temperature',
    category: 'Inference // Modulation',
    unlockedAtStep: 'oracle_unlocked',
    paragraphs: [
      'Temperature (T) scales the raw model logits before computing the softmax function. As T approaches 0, the highest-probability token consumes the entire probability mass, collapsing into greedy deterministic argmax. At high T > 1, differences between logits are flattened, spreading probability across improbable and eccentric tokens.',
      'Tuning temperature allows the scholar to dial between robotic predictability (T=0.2), balanced creativity (T=0.7), and chaotic glossolalia (T >= 1.5).'
    ],
    formulaPlain: 'p_i = exp( z_i / T ) / sum_j( exp( z_j / T ) )',
    widgetType: 'temperature_widget'
  },

  top_k_top_p: {
    id: 'top_k_top_p',
    title: 'Top-K & Nucleus (Top-P) Filtering',
    category: 'Inference // Truncation',
    unlockedAtStep: 'oracle_unlocked',
    paragraphs: [
      'Raw softmax leaves an endless tail of hundreds of improbable tokens with tiny non-zero probabilities. Without truncation, rare and nonsensical tokens will eventually be drawn during long generations, completely derailing coherence.',
      'Top-K restricts candidate tokens strictly to the K highest-probability choices. Top-P (nucleus sampling) dynamically trims the vocabulary to the smallest subset of tokens whose cumulative probability exceeds threshold p, allowing broad exploration when uncertainty is high and strict focus when the next word is obvious.'
    ],
    formulaPlain: 'V^(p) = min { V\' subset V : sum_{i in V\'} p_i >= p }',
    widgetType: 'top_kp_widget'
  },

  min_p: {
    id: 'min_p',
    title: 'Min-P Dynamic Truncation',
    category: 'Inference // Dynamic Truncation',
    unlockedAtStep: 'oracle_unlocked',
    paragraphs: [
      'While Top-P sums probabilities until a fixed mass threshold is met, Min-P dynamically prunes candidates relative to the highest token probability: only tokens with p_i >= p_max * min_p are retained.',
      'This creates self-adjusting context sensitivity: when the model is confident (p_max = 0.90), a 0.05 min_p aggressively prunes any token below 0.045, preventing hallucinations. When uncertain (p_max = 0.10), the threshold drops to 0.005, permitting rich narrative diversity without arbitrary top-k cutoffs.'
    ],
    formulaPlain: 'Threshold = max(p) * min_p ; Filter: { i in V : p_i >= Threshold }',
    widgetType: 'min_p_widget'
  },

  next_token_distribution: {
    id: 'next_token_distribution',
    title: 'Next-Token Distribution & Entropy',
    category: 'Inference // Foundations',
    unlockedAtStep: 'oracle_unlocked',
    paragraphs: [
      'The core output of a causal language model is not text, but a probability distribution over the entire vocabulary for what follows the prompt. The width and shape of this distribution reflect the model’s certainty.',
      'Shannon entropy (H = -sum p_i log2 p_i) measures this uncertainty in bits. When predicting after "To be, or not to ", entropy drops near zero as "be" dominates. At branching narrative junctures, entropy spikes, reflecting genuine branching potential.'
    ],
    formulaPlain: 'H(X) = - sum_{i=1}^{V} p_i * log_2( p_i )',
    widgetType: 'next_token_dist_widget'
  },

  fine_tuning: {
    id: 'fine_tuning',
    title: 'Domain Adaptation & Fine-Tuning',
    category: 'Transfer // Domain Adaptation',
    unlockedAtStep: 'oracle_unlocked',
    paragraphs: [
      'Pretrained language models encode rich syntactic priors, but transfer to a new literary domain encounters severe distribution shift. When the Elder-H model (pretrained on Shakespeare) evaluates on Jane Austen’s Pride and Prejudice, zero-shot cross-entropy is 4.418 nats/token—underperforming the bigram baseline (3.554 nats/token) due to heavy vocabulary fragmentation.',
      'Through domain adaptation on Austen’s text, held-out validation loss plunges from 4.418 to 2.556 nats/token (+1.86 nats gain). The network rapidly learns 19th-century Regency syntax, dialogue rhythms, and characteristic vocabulary without training an architecture from scratch.'
    ],
    formulaPlain: 'Loss_Adapted = -ln P_θ(Austen_HeldOut) ; Δ_Gain = 4.418 - 2.556 = +1.862 nats',
    widgetType: 'fine_tuning_widget'
  },

  lora: {
    id: 'lora',
    title: 'LoRA: Small Add-On Learning',
    category: 'Transfer // Domain Adaptation',
    unlockedAtStep: 'oracle_unlocked',
    paragraphs: [
      'The Elder has already learned from a lot of text. That knowledge lives in big tables of numbers called weights. LoRA freezes them. They never change, so the new lesson cannot overwrite them, and you can remove the lesson at any time.',
      'Next to each frozen table, LoRA adds two thin ones, A and B. A turns the input into a few short notes. B turns those notes into a small correction. The correction is added to what the frozen table already says. The number of notes is called the rank.',
      'Training again would change every weight. LoRA learns only A and B: 73,728 numbers at rank 8. There is much less to update and to save. The model still reads the text through all its frozen weights, so each step is not free.'
    ],
    formulaPlain: 'New table = Frozen table + scale × (A × B)',
    widgetType: 'lora_widget'
  },

  replay_buffer: {
    id: 'replay_buffer',
    title: 'Experience Replay & Co-Training',
    category: 'Transfer // Regularization',
    unlockedAtStep: 'oracle_unlocked',
    paragraphs: [
      'To prevent catastrophic forgetting during domain specialization, experience replay interleaves batches from the original pretraining corpus into the fine-tuning stream. This anchors shared attention heads and unembedding projections.',
      'At 50% Shakespeare replay mix, training the Elder-H model on Austen for 3,000 steps achieves an Austen held-out loss of 2.556 nats/token (+1.862 nats gain) while strictly bounding Shakespeare validation degradation to +0.134 nats (well within the ≤ 0.15 budget). Replay preserves dual-domain mastery.'
    ],
    formulaPlain: 'Batch = (1 - α) · Austen_Tokens + α · Shakespeare_Tokens ; α ∈ {0.25, 0.50}',
    widgetType: 'replay_widget'
  },

  catastrophic_forgetting: {
    id: 'catastrophic_forgetting',
    title: 'Catastrophic Forgetting',
    category: 'Transfer // Failure Modes',
    unlockedAtStep: 'oracle_unlocked',
    paragraphs: [
      'Catastrophic forgetting occurs when gradient updates on a specialized target domain overwrite the shared representations required for upstream capabilities. Without regularization, optimizing exclusively on a new corpus damages the pretraining manifold.',
      'Without replay, fine-tuning Elder-H exclusively on Jane Austen causes held-out Shakespeare General VAL loss (base 3.1598 nats/tok, 1.3673 nats/char, PPL 23.57 on shakespeare-4play-v2) to rise well above the +0.10 nat forgetting bound (e.g. +0.8693 nats after 1,000 steps at 0% replay).'
    ],
    formulaPlain: 'Forgetting_Drift = Loss_Shakespeare_Val(θ_tuned) - Loss_Shakespeare_Val(θ_base) > 0.10 nats',
    widgetType: 'forgetting_widget'
  },

  domain_shift: {
    id: 'domain_shift',
    title: 'Domain Shift & Vocabulary Mismatch',
    category: 'Data Pipeline // Representations',
    unlockedAtStep: 'oracle_unlocked',
    paragraphs: [
      'Domain shift arises when evaluation data diverges from the training distribution in vocabulary, register, and grammar. Because the bpe1024-v2 vocabulary was constructed on Shakespeare, 17.47% of Austen words fragment into 4 or more constituent subword tokens (e.g. "universally" into 6 tokens, "neighbourhood" into 6 tokens).',
      'On held-out Austen chapters 53–61, baseline cross-entropy measures: Uniform (6.932 nats), Unigram (5.592 nats), Bigram (3.554 nats), Trigram (3.741 nats). Untuned Elder-H begins at 4.418 nats, but domain adaptation closes this gap, reducing cross-entropy to 2.556 nats.'
    ],
    formulaPlain: 'P&P_Fragmentation(≥4 tokens) = 17.47% ; Untuned_Base = 4.418 vs Adapted = 2.556',
    widgetType: 'domain_shift_widget'
  },

  ngram: {
    id: 'ngram',
    title: 'The N-Gram Language Model',
    category: 'Foundations // Count-Based Models',
    unlockedAtStep: 'fen_beacon',
    paragraphs: [
      'An N-Gram model approximates language by assuming the probability of token w depends solely on the preceding n-1 tokens. Probabilities are estimated by tallying co-occurrence frequencies directly from a text corpus.',
      'In NeuroArena, the Loom builds discrete tables for orders 1 through 5 over the player’s cleaned vault tokens. For the ~174k vault, Kneser-Ney yields: unigram 5.816 nats, bigram 4.520 nats, trigram 4.313 nats, 4-gram 4.362 nats, and 5-gram 4.397 nats.'
    ],
    formulaPlain: 'P(w_i | w_{i-n+1} ... w_{i-1}) = Count(w_{i-n+1} ... w_i) / Count(w_{i-n+1} ... w_{i-1})',
    widgetType: 'ngram_widget'
  },

  context: {
    id: 'context',
    title: 'The Context Window',
    category: 'Architecture // Sequence Length',
    unlockedAtStep: 'fen_beacon',
    paragraphs: [
      'Context defines how much history a model inspects when predicting the next token. An order-n model has a rigid context length of exactly n-1 tokens. An order-2 model sees 1 token of past text, while an order-5 model sees 4 tokens.',
      'While expanding context allows models to capture grammatical clauses and phrases, count tables scale exponentially with context length. In contrast, neural transformers can sustain 64 to 2,048 tokens of context without combinatorial explosion.'
    ],
    formulaPlain: 'Context_Length = n - 1 ; Context_Space = |V|^{n-1} = 1024^{n-1}',
    widgetType: 'context_widget'
  },

  sparsity: {
    id: 'sparsity',
    title: 'The Curse of Sparsity',
    category: 'Foundations // Statistical Limits',
    unlockedAtStep: 'loom_build_bigram',
    paragraphs: [
      'As context length n increases, the number of possible token combinations explodes as |V|^n. Because human language is vast, almost all valid phrases never appear in the training corpus—a catastrophic statistical reality called sparsity.',
      'Without backoff, naive Add-k models suffer catastrophic sparsity past n=3: on our 2.08M training corpus, 96.87% of bigrams appear, but only 75.88% of trigrams, 47.11% of 4-grams, and 25.42% of 5-grams are observed on validation text, causing naive loss to explode from 3.959 (n=3) to 4.904 (n=4) and 5.891 (n=5). In contrast, Interpolated Kneser-Ney smooths missing contexts and plateaus gracefully: 3.529 (n=3) to 3.517 (n=4) and 3.579 (n=5).'
    ],
    formulaPlain: 'VAL_Seen_Fraction: 1-gram = 100% → 3-gram = 75.88% → 5-gram = 25.42% ; Naive_Loss: 3.959 → 5.891 vs KN_Loss: 3.529 → 3.579',
    widgetType: 'sparsity_widget'
  },

  smoothing_backoff: {
    id: 'smoothing_backoff',
    title: 'Smoothing and Backoff',
    category: 'Foundations // Probability Adjustments',
    unlockedAtStep: 'loom_unseen_context',
    paragraphs: [
      'When an n-gram model encounters an unseen context, naive maximum likelihood estimates assign zero probability, yielding infinite loss. Smoothing redistributes probability mass to unobserved events, while backoff cascades to shorter histories.',
      'Interpolated Kneser-Ney (KN) calculates lower-order continuation counts rather than raw frequencies, subtracting absolute discounts (D_1..D_5 tuned on held-out text) and interpolating residual mass backwards. In the Loom, this allows the fraying display to show exactly what percentage of probability mass is contributed by each order.'
    ],
    formulaPlain: 'P_KN(w | u) = max(c(u, w) - D, 0) / c(u) + λ(u) · P_KN(w | u[1..]) ; λ(u) = (D / c(u)) · |{w : c(u, w) > 0}|',
    widgetType: 'smoothing_widget'
  },

  perplexity: {
    id: 'perplexity',
    title: 'Perplexity & Cross-Entropy',
    category: 'Evaluation // Information Theory',
    unlockedAtStep: 'workbench_train_scout',
    paragraphs: [
      'Perplexity is the exponentiated cross-entropy loss (PPL = exp(loss)), representing the effective branching factor—the number of equally likely tokens the model is choosing between at each step. Lower perplexity indicates greater predictive confidence.',
      'On the canonical bpe1024-v2 Shakespeare General VAL set (splitId shakespeare-4play-v2: 4 whole works, 214,980 tokens, 0% overlap with 40-work TRAIN), uniform random guessing yields PPL 1,024.0 (loss 6.932 nats). The unigram baseline drops perplexity to 316.8 (5.758 nats), bigram to 55.6 (4.018 nats), Kneser-Ney trigram to 34.1 (3.529 nats), and clean Elder-H (12,000 steps, full context T=128) achieves PPL 23.57 (3.1598 nats/tok, 1.3673 nats/char). Note: Elder-H was pretrained on all 40 works of Canonical TRAIN (including Hamlet, Henry IV Part 1, and The Two Gentlemen of Verona), so Elder-H is never scored on the 3-play Sealed Test set.'
    ],
    formulaPlain: 'Perplexity = exp(Loss_nats) ; PPL: Uniform=1024.0 → Unigram=316.8 → Bigram=55.6 → Trigram_KN=34.1 → Elder-H=23.57',
    widgetType: 'perplexity_widget'
  },

  why_neural_nets_generalize: {
    id: 'why_neural_nets_generalize',
    title: 'Why Neural Networks Generalize',
    category: 'Architecture // Representations',
    unlockedAtStep: 'workbench_train_scout',
    paragraphs: [
      'Count-based n-gram models treat every token as an isolated orthogonal dimension: seeing "the king commands" provides zero statistical evidence for "the monarch commands". When word combinations shift, count tables fail immediately.',
      'Neural networks embed discrete tokens into continuous vector spaces where semantically related words cluster together. On ~174k-token player vaults in the canonical v2 world, Scout (96/3/3/384, 1,500 steps, ~40.5 s in the Camp on WebGPU) beats the vault KN Bigram (4.485–4.524 nats) on 3/3 runs and reaches its best validation checkpoint (4.237–4.383 nats) at steps 1,375–1,500. In Compatibility Mode (CPU/WASM SIMD128, no WebGPU), the compact Pebble-3L preset (48/3/3/192, 137k params, T=64, 3,000 steps, ~43 s on 4T) beats the raw 174k KN Bigram (4.5195 nats) on 5/5 verified seeds (4.3889–4.4321 nats/tok, zero margin required). For players who want to go further on CPU, the optional Pebble-XL Crossover Stretch (64/4/4/256, 270k params, 400k clean world-corpus tokens, 6,000 steps) beats the raw 400k KN Trigram (4.0398 nats) on 3/3 seeds (3.9501–3.9859 nats/tok). An optional lazy-downloaded Elder Pebble checkpoint (~287 KB INT8) lets Oracle and Observatory run on CPU without WebGPU — honestly described as "a tiny elder" that is still learning, producing Shakespearean fragments rather than fluent writing.'
    ],
    formulaPlain: 'Representation: N-Gram = One-Hot Orthogonal ∈ R^{1024} vs Neural = Dense Continuous Vector ∈ R^d',
    widgetType: 'generalization_widget'
  },

  color_language: {
    id: 'color_language',
    title: 'Visual Color Language (Accessible ML Signals)',
    category: 'Craft // Luminous Diorama',
    unlockedAtStep: 'arrival',
    paragraphs: [
      'Every luminous cue in NeuroArena pairs ONE fixed hue with a distinct geometric symbol so meaning is readable regardless of color vision: Cyan ◆ (#22D3EE) marks data and tokens, Amber ▲ (#E8A33D) marks loss and gradients, Violet ◎ (#A78BFA) marks attention patterns, Green ✓ (#6BBF7A) marks validated healthy runs, Red-Magenta ✖ (#E11D74) marks leakage or divergence, and White-Gold ✦ (#FFF0C2) marks checkpoints and Sealed Verdicts.',
      'Your companion fox-sprite Gradient uses the same language live in the world: cyan bursts when eating harvested shards, spinning violet halo during training, happy green hops when loss drops, amber flinch on loss spikes, puffed amber stare when overfitting, red-magenta alert ears on detected leakage, and white-gold celebration when saving a checkpoint.'
    ],
    formulaPlain: '◆ Data (#22D3EE) · ▲ Loss (#E8A33D) · ◎ Attention (#A78BFA) · ✓ Validated (#6BBF7A) · ✖ Leakage (#E11D74) · ✦ Checkpoint (#FFF0C2)',
    widgetType: 'baseline_bars'
  }
};
