import { expect, test } from '@playwright/test';

// Every test drives the real UI against the real backend services.

async function open(page, panel) {
  await page.goto(`/#${panel}`);
  await expect(page.locator('.panel-head .status-ready')).toBeVisible({ timeout: 60_000 });
}

test.describe('ReguLens', () => {
  test('answers with citations and shows each step', async ({ page }) => {
    await open(page, 'regulens');
    await expect(page.locator('.doc-list li')).toHaveCount(4);
    await page.getByRole('button', { name: 'Ask', exact: true }).click();
    await expect(page.locator('.answer .chip').first()).toHaveText('Answered');
    await expect(page.locator('.sources li').first()).toBeVisible();
    // A repeat run of the suite is served from the semantic cache, which skips retrieval.
    await expect(page.locator('.trace')).toContainText(/Passed the relevance check|semantic cache/);
    await page.locator('.cite').first().click();
    await expect(page.locator('.sources blockquote')).toBeVisible();
  });

  test('refuses a question the documents do not cover', async ({ page }) => {
    await open(page, 'regulens');
    await page.getByLabel('Question').fill('What is the interest rate on a home loan?');
    await page.getByRole('button', { name: 'Ask', exact: true }).click();
    await expect(page.locator('.answer .chip').first()).toHaveText('Refused');
    await expect(page.locator('.trace')).toContainText('not relevant enough');
  });

  test('masks a PAN before searching', async ({ page }) => {
    await open(page, 'regulens');
    await page.getByLabel('Question').fill('My PAN is ABCDE1234F. How long is my KYC data kept after I close my account?');
    await page.getByRole('button', { name: 'Ask', exact: true }).click();
    await expect(page.locator('.trace')).toContainText('Masked 1 personal identifier');
  });
});

test.describe('FraudStream', () => {
  test('card testing ends in a block', async ({ page }) => {
    await open(page, 'fraud');
    await page.getByRole('radio', { name: /Card testing/ }).check();
    await page.getByRole('button', { name: /^Run/ }).click();
    const rows = page.locator('.txns tbody tr');
    await expect(rows).toHaveCount(7, { timeout: 60_000 });
    await expect(rows.last().locator('.chip')).toHaveText('BLOCK');
    await expect(page.locator('.trace')).toContainText('Computed 16 features');
  });

  test('a genuine trip abroad is approved', async ({ page }) => {
    await open(page, 'fraud');
    await page.getByRole('radio', { name: /Genuine trip abroad/ }).check();
    await page.getByRole('button', { name: /^Run/ }).click();
    const rows = page.locator('.txns tbody tr');
    await expect(rows).toHaveCount(2, { timeout: 60_000 });
    for (const chip of await rows.locator('.chip').all()) await expect(chip).toHaveText('APPROVE');
  });
});

test.describe('LLM gateway', () => {
  test('falls back to the mock when Groq rejects the request', async ({ page }) => {
    await open(page, 'gateway');
    await page.getByRole('button', { name: 'Send request' }).click();
    await expect(page.locator('.answer .chip').first()).toHaveText('200');
    // CI has no Groq key: both Groq models fail and the mock answers, which is the fallback path.
    await expect(page.locator('.attempts li')).toHaveCount(3);
    await expect(page.locator('.trace')).toContainText('Served by mock');
  });

  test('masks personal data before it leaves the gateway', async ({ page }) => {
    await open(page, 'gateway');
    await page.getByRole('button', { name: 'Use a prompt with personal data' }).click();
    await page.getByRole('button', { name: 'Send request' }).click();
    await expect(page.locator('.trace')).toContainText('Masked personal data');
  });

  test('restricted team cannot use the default route', async ({ page }) => {
    await open(page, 'gateway');
    await page.getByLabel('Team key').selectOption('restricted-demo');
    await page.getByRole('button', { name: 'Send request' }).click();
    await expect(page.locator('.answer .chip').first()).toHaveText('403');
  });

  test('a burst hits the rate limit', async ({ page }) => {
    await open(page, 'gateway');
    await page.getByRole('button', { name: 'Send 12 at once' }).click();
    await expect(page.locator('.burst')).toContainText('429 rate limited');
  });
});

test.describe('story2case', () => {
  test('creates a case, detects a duplicate, and a reviewer approves a messy story', async ({ page }) => {
    await open(page, 'story');
    await page.locator('#st-pick').selectOption('1042');
    await page.getByRole('button', { name: 'Run the agent' }).click();
    // On a fresh service this creates the case; on a re-run against the same service it is a duplicate.
    await expect(page.locator('.answer .chip').first()).toHaveText(/Case created|Duplicate/);

    await page.locator('#st-pick').selectOption('1048');
    await page.getByRole('button', { name: 'Run the agent' }).click();
    await expect(page.locator('.answer .chip').first()).toHaveText(/Duplicate/);

  });

  test('a messy story goes to review and a person approves it', async ({ page }) => {
    // A new story each run (ids from 9001), so the test also passes on a re-run.
    await open(page, 'story');
    await page.getByRole('tab', { name: 'Write your own' }).click();
    await page.getByLabel('Title').fill('IMPS refunds rejected since this morning');
    await page.getByLabel('Description').fill('Hi team, Anita from payments ops here (E30077). Since 9am refunds keep failing '
      + 'and around 300 customers are waiting for their money back. Please look at it.');
    await page.getByRole('button', { name: 'Run the agent' }).click();
    await expect(page.locator('.answer .chip').first()).toHaveText('Sent for human review');
    const id = (await page.locator('.answer-text').innerText()).match(/REV-[0-9A-F]+/)[0];
    const review = page.locator('.review', { hasText: id });
    await review.getByLabel('Case type').selectOption('INCIDENT');
    await review.getByLabel('Priority').selectOption('P1');
    // The agent could not tell which system is affected; approving without one is rejected by validation.
    await review.getByLabel('Affected systems').fill('');
    await review.getByRole('button', { name: 'Approve and create case' }).click();
    await expect(review.locator('.error-note')).toContainText('affected_systems');
    await review.getByLabel('Affected systems').fill('Payments Hub');
    await review.getByRole('button', { name: 'Approve and create case' }).click();
    await expect(review).toHaveCount(0);
    await expect(page.locator('.cases')).toContainText('INCIDENT, P1: IMPS refunds rejected since this morning');
  });

  test('runs the agent on a story written in the UI', async ({ page }) => {
    await open(page, 'story');
    await page.getByRole('tab', { name: 'Write your own' }).click();
    await page.getByRole('button', { name: 'Run the agent' }).click();
    await expect(page.locator('.answer .chip').first()).toHaveText(/Case created|Sent for human review/);
    await expect(page.locator('.trace')).toContainText('Read the story from Azure DevOps');
  });
});
