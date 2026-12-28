# Contributing

1. Open an issue first. Say who has the problem and what they do today.
2. Check it against [`docs/roadmap.md`](docs/roadmap.md). Impact has one job.
3. Make a branch, change one thing, and open a pull request.

Before you push:

```bash
pip install -r requirements-dev.txt
playwright install chromium
python build_demo.py
pytest
```

A change is ready when:

- the tests pass, including the accessibility check
- every new word exists in English and Italian, in `static/words.js`
- spacing and type come from the tokens in `static/style.css`
- a new claim about the law has a source in [`docs/legal-review.md`](docs/legal-review.md)
- nothing contains real personal data
