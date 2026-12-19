# Prism regression suite (web app + admin console)

Automated checks for the Prism staging regression, taken from
`Prism_R1_Test_Cases_R3(1).xlsx` ("Regression Test Suite" plus the module sheets).
Every test title starts with the sheet's Test Case ID.

## What is in here

| File | What it checks | Changes anything? |
|---|---|---|
| `admin-statistics.spec.ts` | Console > Statistics: tabs, periods, filters, totals, BDT rate maths | No (read-only) |
| `admin-costs.spec.ts` | Console > Prism's own costs and Token usage | No (read-only) |
| `admin-access.spec.ts` | Console routes and API refuse visitors / web-app users; misc read-only checks | No |
| `user-ui.spec.ts` | Sign-in/out, sign-up checks, usage, attachments, avatars, notifications, terms | Only its own temporary state (name changed and restored, notices marked read) |
| `prompt-lab.spec.ts` | Prompt Lab browsing, search, favourites, Use in chat | Favourites (cleared afterwards); adds 1 use to a prompt |
| `payments-ui.spec.ts` | Packages per country, billing, support page, payment result page | No. **No Buy button is ever clicked.** |
| `lockout.spec.ts` | 5 wrong passwords lock sign-in | **Locks the QA account's sign-in for a while** — runs last, on its own |
| `../languages/languages-rtl.spec.ts` | Languages and RTL sheet | Account language (reset to English) |

## Rules the suite follows

- **No payments.** Nothing is bought; payment cases that need a purchase or a webhook are not automated.
- **No AI messages by default.** Tests that send real AI messages are tagged `@ai` and only run when asked.
- **Admin settings are not changed** in this batch. The admin-change batch (records the old value, changes it,
  restores it even on failure) is separate.
- Prices, multipliers and API keys are never changed by automation.

## How to run

```bash
npm install
node scripts/run-regression.mjs          # everything except @ai, then the lockout pass
node scripts/run-regression.mjs --ai     # also the tests that send AI messages (costs tokens)
npx playwright test tests/regression/prompt-lab.spec.ts   # one file
npx playwright show-report reports/html  # open the last report
```

Credentials come from `.env` (never commit it):

```
PRISM_BASE_URL=https://st-app.useprismai.com
PRISM_EMAIL=...
PRISM_PASSWORD=...
PRISM_ADMIN_URL=https://console-st.useprismai.com
PRISM_ADMIN_EMAIL=...
PRISM_ADMIN_PASSWORD=...
```

## Results for the Excel sheet

`node scripts/build-results.cjs <out.xlsx>` merges the run with the case list in `plan/inventory.json`
and writes one sheet per module (Test Case ID, Severity, Status, Automation comment) using the
workbook's own words: Passed, Failed, Blocked, Not Executed.

## Notes

- **After the lockout pass the QA account cannot sign in for 35–50 minutes** (observed on 3 Dec 2026;
  the message says "a few minutes"). Every sign-in attempt during the lock may extend it, so do not start
  another run until the lock has ended.

- Tests run one at a time (`workers: 1`) because they share one user and one admin account.
- The country for package tests is set with the `cf-ipcountry` header (BD = local bKash packages, GB = international card packages).
- The admin console signs out older sessions after a while; the `admin-setup` step signs in fresh on every run.
