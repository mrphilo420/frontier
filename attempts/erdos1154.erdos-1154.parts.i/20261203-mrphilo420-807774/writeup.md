# Partial progress on Erdős Problem 1154

## 1. The problem

Erdős Problem 1154 asks, in the form formalised here (`erdos_1154.parts.i`):

> For every `α ∈ [0,1]`, is there a subring `R ⊆ ℝ` with `dim_H R = α`?

The companion part (ii) asks the same for subfields. The problem is open. The known
landscape is unusually sharp:

- **Erdős–Volkmann (1966).** For every `α ∈ [0,1]` there is an *additive subgroup*
  `G ⊆ ℝ` with `dim_H G = α`. The construction is explicit, digit-theoretic, and is
  recalled in §4.
- **Falconer (1984).** A subring of `ℝ` with Hausdorff dimension `α ∈ (1/2, 1)` cannot be
  Borel or Suslin.
- **Edgar–Miller (2001, 2003).** A real-closed analytic subfield has dimension `0` or `1`,
  and more generally a Borel or analytic subring of `ℝ` has dimension `0` or equals `ℝ`.
- **Mauldin (2016).** Assuming the continuum hypothesis, subfields of `ℝ` exist with every
  Hausdorff dimension `α ∈ [0,1]`.

Thus the ring/field problem is genuinely set-theoretic in the intermediate range: any
witness for `0 < α < 1` must be a non-Borel (indeed non-Suslin) object.

## 2. What this attempt does and does not do

This is a **partial** attempt. It does not construct a subring of intermediate dimension.
It establishes three structural facts and then isolates the digit-counting technique that
does give the group case, in a form that transfers to conformal graph-directed dimension
bounds.

### 2.1 Positive-dimensional subrings are dense (Lean-checked)

**Proposition 1.** If `R ⊆ ℝ` is a subring and `dim_H R > 0`, then `R` is dense in `ℝ`.

*Proof.* Suppose `R` is not dense. Additive subgroups of `ℝ` are either dense or cyclic
(`AddSubgroup.dense_or_cyclic`). So `R = aℤ` for some `a ∈ ℝ`. That is countable, hence
`dim_H R = 0` (`Set.Countable.dimH_zero`), a contradiction. ∎

The formal statement is `dense_of_dimH_pos` in `partial.lean`.

### 2.2 Closed positive-dimensional subrings are `ℝ` (Lean-checked)

**Proposition 2.** If `R ⊆ ℝ` is a closed subring and `dim_H R > 0`, then `R = ℝ`.

*Proof.* By Proposition 1, `R` is dense; a dense closed set is everything. ∎

This is the closed special case of the Edgar–Miller dichotomy. The formal statement is
`eq_top_of_isClosed_of_dimH_pos`. The proof is two lines because the work is in
Proposition 1.

### 2.3 Positive-measure subrings are `ℝ` (classical proof)

**Proposition 3.** If `R ⊆ ℝ` is a measurable subring with positive Lebesgue measure,
then `R = ℝ`.

*Proof.* By Steinhaus's theorem, a measurable set `A` of positive measure has `A - A`
containing an interval `(-δ, δ)`. Since `R` is an additive subgroup, `R - R ⊆ R`, so
`(-δ, δ) ⊆ R`. A subring containing a neighbourhood of `0` is all of `ℝ`: it is an open
subgroup, hence also closed, and `ℝ` is connected. ∎

The last step is the Lean theorem `eq_top_of_mem_nhds_zero`; the Steinhaus input is
classical and is not formalised here.

### 2.4 The endpoints

`α = 0` is witnessed by `ℚ` and `α = 1` by `ℝ`; both are already checked in the pinned
`formal-conjectures` file (`erdos_1154.variants.exists_subfield_dimH_eq_zero` and
`..._eq_one`). They are not claimed as new here.

## 3. Why the intermediate range resists these tools

Propositions 1–3 explain the shape of the obstruction. A subring of intermediate dimension
would have to be:

- dense (Proposition 1), so not a discrete cyclic subgroup;
- non-closed and, by Edgar–Miller, non-Borel and non-analytic;
- of measure zero (Proposition 3).

The Erdős–Volkmann groups have exactly this character: they are dense digit sets of
measure zero. What fails for rings is closure under multiplication. In the factorial
digit model, addition is controlled by a carry rule, but multiplication mixes digits in a
way that the digit-window definition does not survive. This is the precise point at which
the group construction stops.

## 4. The transferable technique: digit windows and cylinder counting

### 4.1 The Erdős–Volkmann construction

Use the Cantor (factorial) expansion

```
x = ⌊x⌋ + Σ_{k≥2} a_k / k!,      0 ≤ a_k < k.
```

For `α ∈ (0,1)`, let `G(α)` be the set of `x` for which there is `κ > 0` such that, for all
large `k`,

```
a_k ≤ κ k^α      or      a_k ≥ k − κ k^α.
```

Erdős and Volkmann prove that `G(α)` is an additive subgroup of `ℝ` and that
`dim_H G(α) = α`. The group law is checked through the carry rule for factorial
expansions; the dimension is a cylinder count.

### 4.2 The count

Fix `κ = j`. At level `n`, an admissible prefix has at most `j k^α + 1` choices for digit
`a_k`, for each `2 ≤ k ≤ n`. Hence the number of level-`n` cylinders is

```
N_n  ≈  j^n (n!)^α · exp(O(n^{1-α})),
```

and each cylinder is an interval of length `1/n!`. Therefore

```
log N_n / log(n!)  →  α.
```

The upper bound `dim_H ≤ α` follows by covering with the level-`n` cylinders. The lower
bound follows from the mass distribution principle with the uniform measure on admissible
digits: a ball of radius comparable to `1/n!` meets only boundedly many level-`n`
cylinders, and `N_n ≳ (n!)^α`. Taking the countable union over `j` preserves the
dimension. This is the whole dimension computation.

### 4.3 Why this is the right template for conformal graph-directed systems

The count above is the scalar, independent-digit case of the standard pressure formula.
For a conformal graph-directed system with edge maps of contraction ratios `r_e`, the
Hausdorff dimension `s` is the root of

```
ρ(A_s) = 1,        (A_s)_{ij} = Σ_{e : i → j} r_e^s,
```

equivalently the exponential growth rate of admissible words balanced against the product
of contraction ratios along the word. The factorial computation is the `1 × 1` case:
`N_n` is the number of admissible words of length `n`, `1/n!` is the product of the
contraction ratios, and the dimension is `lim log N_n / log(1/diam_n)`.

This is precisely the step that the `(3,2)` Glynn-correspondence papers perform with a
`3 × 3` edge-refined matrix: the certified spectral radius there is the matrix analogue of
`lim N_n^{1/n}`. The transferable content of Erdős–Volkmann is therefore not the group law
but the **cylinder-counting lemma**: count admissible prefixes, divide logarithms, and let
the contraction product supply the denominator. That lemma is insensitive to whether the
branches come from digits, from inverse branches of a correspondence, or from a
graph-directed system.

## 5. What is not claimed

- No subring or subfield of Hausdorff dimension `α` for `0 < α < 1` is constructed.
- Proposition 3 is stated for measurable subrings; no measurability is claimed for an
  arbitrary subring.
- The Erdős–Volkmann construction is recalled, not re-proved; the group law and the lower
  bound are cited to the original paper.
- `partial.lean` is a writeup attachment. It is compiled locally, but writeups are not
  machine-checked for a verdict by the Frontier checker.

## References

- P. Erdős and B. Volkmann, *Additive Gruppen mit vorgegebener Hausdorffscher Dimension*,
  J. Reine Angew. Math. **221** (1966), 203–208.
- K. J. Falconer, *Rings of fractional dimension*, Mathematika **31** (1984), 25–27.
- G. A. Edgar and C. Miller, *Hausdorff dimension, analytic sets and transcendence*, Real
  Anal. Exchange (2001/02), 335–339.
- G. A. Edgar and C. Miller, *Borel subrings of the reals*, Proc. Amer. Math. Soc. **131**
  (2003), 1121–1129.
- R. D. Mauldin, *Subfields of ℝ with arbitrary Hausdorff dimension*, Math. Proc. Cambridge
  Philos. Soc. (2016), 157–165.
- erdosproblems.com/1154.
