// Where the caret sits across a text input, 0 (left edge) to 1 (right edge), measured with a hidden mirror
// span that copies the input's font. Works for any value length: the input's own scroll is subtracted.

let mirror: HTMLSpanElement | null = null

function getMirror() {
  if (!mirror) {
    mirror = document.createElement('span')
    mirror.setAttribute('aria-hidden', 'true')
    mirror.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden;white-space:pre;pointer-events:none'
    document.body.append(mirror)
  }
  return mirror
}

export function caretProgress(input: HTMLInputElement): number {
  const style = getComputedStyle(input)
  const span = getMirror()
  span.style.font = style.font
  span.style.letterSpacing = style.letterSpacing
  span.style.textTransform = style.textTransform
  const end = (input.selectionDirection === 'backward' ? input.selectionStart : input.selectionEnd) ?? input.value.length
  span.textContent = input.value.slice(0, end)
  const padLeft = parseFloat(style.paddingLeft) || 0
  const x = padLeft + span.getBoundingClientRect().width - input.scrollLeft
  return Math.min(1, Math.max(0, x / Math.max(1, input.clientWidth)))
}
