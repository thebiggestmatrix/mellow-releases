const declaration = /(?:"(?:\\.|[^"\\])*"|[^";])+/g;

function strengthen(rules: CSSRuleList): void {
  for (const rule of rules) {
    if (rule instanceof CSSStyleRule || rule instanceof CSSNestedDeclarations) {
      const { style } = rule;
      style.cssText = (style.cssText.match(declaration) ?? []).map((each) => each.trim()).filter(Boolean).map((each) => (/!\s*important$/i.test(each) ? each : `${each} !important`)).join(';');
    }
    if ('cssRules' in rule) strengthen(rule.cssRules as CSSRuleList);
  }
}

export function strongStyle(text: string): string {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(text);
  strengthen(sheet.cssRules);
  return [...sheet.cssRules].map(({ cssText }) => cssText).join('\n');
}
