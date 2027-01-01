const panel = document.querySelector<HTMLElement>('#support')!;

export function connectSupport(): void {
  document.querySelector('#open-support')!.addEventListener('click', () => {
    document.querySelector<HTMLElement>('#menu')!.hidePopover();
    panel.showPopover({ source: document.querySelector<HTMLElement>('#menu-button')! });
  });
  for (const button of panel.querySelectorAll('button')) {
    button.addEventListener('click', () => {
      panel.hidePopover();
      mellow.send({ type: 'new-tab' });
      mellow.send({ type: 'navigate', text: button.value });
    });
  }
}
