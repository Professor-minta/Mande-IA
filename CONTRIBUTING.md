# Contributing to Mande-IA

Thank you for helping build useful, respectful technology for Bambara speakers.

## Good contributions

- Correct a Bambara phrase and explain the preferred wording or regional variation.
- Add a Bambara phrase together with French and English meanings.
- Suggest a test case that helps measure whether a response is useful and respectful.
- Improve accessibility, reliability, privacy, or documentation.
- Write an evaluation question, or score model answers as an independent Bambara speaker: see [`evaluation/README.md`](evaluation/README.md). Evaluation questions never go into training data.

## Development setup

```bash
git clone https://github.com/Professor-minta/Mande-IA.git
cd Mande-IA
cp .env.example .env
npm install
npm start
```

The app runs on [http://localhost:3001](http://localhost:3001). Put your own keys in `.env` (at least `ANTHROPIC_API_KEY` and `SESSION_SECRET`). Never commit `.env`.

Where to start:

- Issues labelled [good first issue](https://github.com/Professor-minta/Mande-IA/labels/good%20first%20issue) are small and well described.
- The [roadmap](ROADMAP.md) shows what matters now.
- Open an issue before a large change, so we can agree on the approach first.

## Phrase format

Use the following format in `public/bambara-demo.js`:

```js
{ category: 'Category', bm: 'Bambara phrase', fr: 'French meaning', en: 'English meaning' }
```

Please avoid presenting one regional wording as the only correct wording. Add a note in the pull request when a phrase varies by region or context.

## Before opening a pull request

1. Do not include `.env`, tokens, passwords, databases, recordings, or private conversations.
2. Test the JavaScript syntax with `node --check public/bambara-demo.js`.
3. Describe the source of the phrase: personal knowledge, language teacher review, or another source that you have permission to use.

## Changes that users can see

When a change is visible in the app, add a short entry at the top of `public/nouveautes.json` in the same commit, and update its `version` value. Write it in plain French for users, not for developers. The app shows it once as a banner, then keeps it in Découvrir → Nouveautés.

## Respect and consent

Everyone who takes part follows the [Code of Conduct](CODE_OF_CONDUCT.md).


Do not submit sensitive personal information, harmful content, or copyrighted text without permission. Mande-IA aims to work with language communities and welcomes corrections made in a respectful way.
