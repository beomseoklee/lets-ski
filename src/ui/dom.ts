export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props?: { class?: string; text?: string; attrs?: Record<string,string> },
  ...children: (Node|string)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (props?.class) node.className = props.class
  if (props?.text) node.textContent = props.text
  for (const [key, value] of Object.entries(props?.attrs ?? {})) node.setAttribute(key, value)
  node.append(...children)
  return node
}

export function button(label: string, onClick: () => void,
  opts?: { class?: string; disabled?: boolean; ariaLabel?: string }): HTMLButtonElement {
  const node = el('button', { text: label, class: 'btn ' + (opts?.class ?? ''), attrs: { type: 'button' } })
  node.disabled = !!opts?.disabled
  if (opts?.ariaLabel) node.setAttribute('aria-label', opts.ariaLabel)
  node.addEventListener('click', onClick)
  return node
}

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
const ability = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 })
export function formatMoney(n: number): string { return money.format(n) }
export function formatAbility(n: number): string { return ability.format(n) }

export function artImage(path: string, fallbackText: string, className?: string): HTMLElement {
  const img = el('img', { class: className, attrs: { alt: '' } })
  img.addEventListener('error', () => {
    img.replaceWith(el('span', { class: className, text: fallbackText }))
  }, { once: true })
  img.src = `${import.meta.env.BASE_URL}art/${path}`
  return img
}
