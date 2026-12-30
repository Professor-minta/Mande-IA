# Roadmap

What is done, what is being built, and what comes next. No date is promised: the order matters more than the calendar. Status is updated when something changes.

## Done

- Mande-IA web app: chat with streaming answers in Bambara, French and English, photos and PDFs, voice, live voice call, accounts.
- WhatsApp assistant on the Meta Cloud API.
- Offline models on Ollama: [v3](https://ollama.com/professor-minta/mande-ia.v3) (Llama 3.2 3B) and [v4](https://ollama.com/professor-minta/mande-ia.v4) (Llama 3.1 8B). Both are prompt-configured: Meta's weights, not fine-tuned.
- Browser demo on Hugging Face: [Mande-IA Chat](https://huggingface.co/spaces/Professorminta/mande-ia-chat).
- First open dataset: [54 trilingual sentences](https://huggingface.co/datasets/Professorminta/mande-ia-bambara-lexicon), with provenance fields, not yet reviewed by other speakers.
- Community collection site [data.mintaservices.com](https://data.mintaservices.com): voice and text, each contribution checked by two other speakers.
- Bambara [evaluation method](evaluation/README.md) and scripts.

## Now

1. **Evaluation questions.** Grow `evaluation/questions.jsonl` from 3 to 200 questions written by Bambara speakers, across the five workstreams.
2. **Independent reviewers.** Find at least two Bambara speakers who score v3 and v4 answers blind.
3. **Lexicon review.** Get each of the 54 sentences confirmed or corrected by other speakers, with their region.
4. **English documentation** for installing, running and contributing.

## Next

1. Publish the first v3 vs v4 evaluation results on the model cards, with the number of questions and reviewers.
2. Run the v5 experiment (LoRA fine-tuning on Llama 3.2 3B) and publish it only if it scores better than v3.
3. Prepare the validated Data-Collections export as a dataset on Hugging Face, with contributor consent and licence.

## Later

- Bambara speech: speech recognition and voice data from Data-Collections.
- Other Mande languages and regional variants.
- Engineering write-ups: infrastructure, security and deployment.

## How to help

See [CONTRIBUTING.md](CONTRIBUTING.md). The quickest way to help is to write evaluation questions or review lexicon sentences if you speak Bambara.
