# Languages and RTL — automated tests

Automates sheet **"Languages and RTL"** (LNG-001 … LNG-024) of `Prism_R1_Test_Cases_R3(1).xlsx`.
Each test title starts with its Test Case ID.

## Run
```bash
npm install
npx playwright install chromium
npm run test:lang      # runs the suite (~6 min)
npm run report         # opens the HTML report (screenshots, traces)
```
Needs a `.env` file in the project root (never commit it):
```
PRISM_BASE_URL=https://st-app.useprismai.com
PRISM_EMAIL=<test account email>
PRISM_PASSWORD=<test account password>
```

## Notes
- Tests run one at a time because they share one account and change its language. Every test resets the account to English.
- LNG-011 and LNG-020 send one real prompt each (uses tokens).
- LNG-018 uses a made-up email so the real account is never locked.
- Manual (marked `fixme`): LNG-017 and LNG-023 need an admin account; LNG-021 needs an email inbox.
