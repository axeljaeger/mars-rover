import { test, expect } from '../../.playwright/node_modules/@playwright/test';

test('API exposes its OpenAPI contract', async ({ request }) => {
  const response = await request.get('/docs-json');
  expect(response.ok()).toBeTruthy();
  expect((await response.json()).info.title).toBe('Mars Rover API');
});

test('mission persists and appears in the browser after reload', async ({ request, page }) => {
  const name = `E2E mission ${Date.now()}`;
  const created = await request.post('/api/static-objects', { data: { name } });
  expect(created.status()).toBe(201);
  const mission = await created.json();
  try {
    const renamed = `${name} renamed`;
    const updated = await request.patch(`/api/static-objects/${mission.id}/rename`, {
      data: { name: renamed },
    });
    expect(updated.ok()).toBeTruthy();
    const stored = await request.get(`/api/static-objects/${mission.id}`);
    expect(stored.ok()).toBeTruthy();
    expect((await stored.json()).name).toBe(renamed);
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'mars rover', exact: true })).toBeVisible();
    await expect(page.getByText(renamed, { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByText(renamed, { exact: true })).toBeVisible();
  } finally {
    const deleted = await request.delete(`/api/static-objects/${mission.id}`);
    expect(deleted.ok()).toBeTruthy();
  }
});
