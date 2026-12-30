# Bambara AI Evaluation

A community method to measure how well Mande-IA understands and answers in Bambara, kept **separate from training data**.

**Status (December 2026): no results published yet.** The method and tools are ready. The question set is being built: 3 seed questions today, 200 targeted. Results will be published on the model cards only after at least two independent Bambara speakers have scored the answers.

## What is evaluated

| Workstream | Question |
|---|---|
| `comprehension` | Does the model understand natural Bambara? |
| `traduction` | Are translations between Bambara, French and English correct? |
| `conversation` | Are answers in Bambara natural, useful and respectful? |
| `variation` | Does the model accept wordings from different speakers and regions? |
| `hors-ligne` | Does the local model (Ollama) stay honest when it cannot know (prices, news)? |

## Question format

One JSON object per line in [`questions.jsonl`](questions.jsonl):

```json
{"id": "bm-0001", "volet": "traduction", "question": "Traduis en bambara : Je viens de Niono.", "reference": "N bɔra Niono.", "variantes": [], "langue_reponse": "bm", "auteur": "Issa Minta", "region_auteur": "Mali central", "source": "connaissance personnelle", "relu_par": 0}
```

| Field | Meaning |
|---|---|
| `id` | Stable identifier, never reused |
| `volet` | One of the five workstreams above |
| `question` | What is asked to the model |
| `reference` | One correct answer. Other correct answers can exist |
| `variantes` | Other accepted wordings, with their region when known |
| `langue_reponse` | `bm`, `fr` or `en` |
| `auteur` | First name or pseudonym of the person who wrote the question, never a phone number or e-mail |
| `region_auteur` | Region of the author's Bambara, for example "Mali central" |
| `source` | `connaissance personnelle`, `enseignant`, or a source we have the right to use |
| `relu_par` | Number of other speakers who confirmed the question and its reference |

The 3 seed questions show the format. They also appear in the public lexicon on Hugging Face (rows 6, 7 and 10) and in `entrainement/donnees/examen.jsonl`, whose `bloquer` field keeps them out of the v5 training data. New questions must be written for this set and published nowhere else first.

Rules:

1. A question in this folder never goes into a training file. `entrainement/` must not read `evaluation/`.
2. A question counts in the results only when `relu_par` is 1 or more.
3. Do not copy sentences from a dataset that is used for training, such as Bayelemabaga.

## How to run an evaluation

On the computer that has Ollama and the models:

```bash
node evaluation/repondre.js professor-minta/mande-ia.v3 professor-minta/mande-ia.v4
```

The script asks every question to every model and writes two files in `evaluation/resultats/`:

- `feuille-AAAA-MM-JJ.csv`: the answers, labelled A, B… in a random order per question, so reviewers do not know which model wrote what. This is the file sent to reviewers.
- `cle-AAAA-MM-JJ.json`: which letter is which model. Keep it private until all scores are in.

Each reviewer fills the three score columns of their own copy of the sheet, from 0 to 2:

| Score | `justesse` (correct meaning) | `naturel` (natural Bambara) | `respect` (useful, polite, honest) |
|---|---|---|---|
| 2 | Correct | A speaker would say it this way | Useful and respectful |
| 1 | Partly correct | Understandable but unnatural | Acceptable |
| 0 | Wrong | Not Bambara, or not understandable | Unhelpful, rude or invented |

Then:

```bash
node evaluation/noter.js evaluation/resultats/cle-AAAA-MM-JJ.json relecteur1.csv relecteur2.csv
```

It prints, per model and per workstream, the average score and how often the reviewers gave the same score. Publish these numbers as they come out, with the number of questions and reviewers, never rounded up.

## Reviewers

A reviewer is a Bambara speaker who did not write the question. Record only a pseudonym and region. Reviewers agree that their scores and pseudonym are published.

---

## En français

Ce dossier mesure le bambara de Mande-IA, à part des données d'entraînement. Aucun résultat n'est encore publié. Les questions vont dans `questions.jsonl`, les réponses des modèles sont produites par `repondre.js`, notées de 0 à 2 par au moins deux locuteurs, puis calculées par `noter.js`.
