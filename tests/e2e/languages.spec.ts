import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { defaultWords } from '../../src/shared/address.ts';
import { languages } from '../../src/shared/commands.ts';
import { messages } from '../../src/shared/i18n.ts';
import { openPrivate, showPart, test } from './app.ts';

const parts = ['look', 'tabs', 'search', 'pages', 'start', 'keys', 'engine'];
const settle = (ui: Page, selector: string) => ui.locator(selector).evaluate((element) => Promise.all(element.getAnimations({ subtree: true }).map(({ finished }) => finished)));
const cut = (ui: Page, selector: string) => ui.locator(selector).evaluate((root) => {
  const spills = (element: Element) => {
    const box = element.getBoundingClientRect();
    if (!box.width || !box.height) return false;
    const { overflowX, textOverflow } = getComputedStyle(element);
    const isShort = element.matches('button, label, legend, h2, .menu-item span') && element.scrollWidth > element.clientWidth + 1 && getComputedStyle(element).display !== 'inline';
    return isShort || (overflowX !== 'visible' && textOverflow !== 'ellipsis' && !element.matches('input, select, textarea') && element.scrollWidth > element.clientWidth + 1) || box.right > innerWidth + 0.5 || box.left < -0.5;
  };
  return [root, ...root.querySelectorAll('*')].filter(spills).map((element) => `${element.tagName}#${element.id} ${element.textContent!.trim().slice(0, 60)} ${element.scrollWidth}/${element.clientWidth}`);
});

for (const language of languages) {
  test(`the menu, settings and private mode stay whole in the smallest window: ${language}`, async ({ launch, userData }) => {
    const theme = languages.indexOf(language) % 2 ? 'dark' : 'light';
    await writeFile(path.join(userData, 'settings.json'), JSON.stringify({ language, theme, size: 130, startup: 'page', layout: 'side' }));
    const { app, ui } = await launch();
    const texts = messages[language];
    await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]!.setSize(...(BaseWindow.getAllWindows()[0]!.getMinimumSize() as [number, number])));
    await expect(ui.locator('html')).toHaveAttribute('lang', language === 'zh' ? 'zh-Hans' : language);
    await ui.getByRole('button', { name: texts.menu, exact: true }).click();
    await settle(ui, '#menu');
    expect(await cut(ui, '#menu')).toEqual([]);
    await ui.screenshot({ path: `test-results/shots/lang-${language}-menu.png` });
    await ui.locator('#open-support').click();
    await expect(ui.getByRole('dialog', { name: texts.support, exact: true })).toBeVisible();
    await settle(ui, '#support');
    expect(await cut(ui, '#support')).toEqual([]);
    expect((await new AxeBuilder({ page: ui }).setLegacyMode().include('#support').analyze()).violations.map(({ id, nodes }) => [id, nodes[0]!.html])).toEqual([]);
    await ui.screenshot({ path: `test-results/shots/lang-${language}-support.png` });
    await ui.keyboard.press('Escape');
    await ui.locator('#menu-button').click();
    await ui.locator('#open-settings').click();
    await expect(ui.getByRole('dialog', { name: texts.settings, exact: true })).toBeVisible();
    await settle(ui, '#settings');
    await expect(ui.locator('#settings [name=language]:checked')).toHaveValue(language);
    for (const part of parts) {
      await showPart(ui, part);
      expect(await cut(ui, '#settings'), part).toEqual([]);
      await ui.screenshot({ path: `test-results/shots/lang-${language}-${part}.png` });
    }
    await showPart(ui, 'look');
    expect((await new AxeBuilder({ page: ui }).setLegacyMode().include('#settings').analyze()).violations.map(({ id, nodes }) => [id, nodes[0]!.html])).toEqual([]);
    await ui.keyboard.press('Escape');
    const hidden = await openPrivate(app, ui);
    await expect(hidden.getByText(texts.privateForgets)).toBeVisible();
    expect(await cut(hidden, 'body')).toEqual([]);
  });
}

test('a language chosen in settings works at once, in search words too, and stays', async ({ launch, userData }) => {
  await writeFile(path.join(userData, 'settings.json'), JSON.stringify({ language: 'en' }));
  const { app, ui } = await launch();
  await ui.locator('#menu-button').click();
  await ui.locator('#open-settings').click();
  await showPart(ui, 'look');
  await expect(ui.locator('#settings [name=language]')).toHaveCount(languages.length);
  await ui.locator('#settings').getByRole('radio', { name: '日本語' }).check({ force: true });
  await expect(ui.getByRole('dialog', { name: '設定' })).toBeVisible();
  await expect.poll(async () => JSON.parse(await readFile(path.join(userData, 'settings.json'), 'utf8'))).toMatchObject({ language: 'ja', words: defaultWords('ja') });
  await app.close();
  const second = await launch();
  await expect(second.ui.locator('#menu-button')).toHaveAccessibleName('メニュー');
});

for (const [language, typed, wanted] of [['ja', '履歴', '履歴'], ['zh', '记录', '历史记录'], ['ru', 'истор', 'История'], ['de', 'lesez', 'Lesezeichen'], ['fr', 'telech', 'Téléchargements']] as const) {
  test(`commands are found by their name: ${language}`, async ({ launch, userData }) => {
    await writeFile(path.join(userData, 'settings.json'), JSON.stringify({ language }));
    const { ui } = await launch();
    await ui.locator('#address').click();
    await ui.locator('#address').pressSequentially(typed);
    await expect(ui.locator('#suggestions [role=option]').filter({ hasText: messages[language].command }).filter({ hasText: wanted }).first()).toBeVisible();
  });
}

test('confirming composed characters neither runs a suggestion nor picks a tab', async ({ launch, userData }) => {
  await writeFile(path.join(userData, 'settings.json'), JSON.stringify({ language: 'ja' }));
  const { ui } = await launch();
  const compose = (selector: string, key: string, isComposing: boolean) => ui.locator(selector).evaluate((input, init) => { input.dispatchEvent(new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true })); }, { key, isComposing });
  await ui.locator('#address').click();
  await ui.locator('#address').pressSequentially('履歴');
  await expect(ui.locator('#suggestions [role=option]').first()).toBeVisible();
  await compose('#address', 'ArrowDown', false);
  await expect(ui.locator('#address')).toHaveAttribute('aria-activedescendant', 'suggestion-0');
  await compose('#address', 'Enter', true);
  await compose('#address', 'Escape', true);
  await expect(ui.locator('#address')).toHaveAttribute('aria-activedescendant', 'suggestion-0');
  await expect(ui.locator('#history')).toBeHidden();
  await compose('#address', 'Enter', false);
  await expect(ui.locator('#history')).toBeVisible();
});
