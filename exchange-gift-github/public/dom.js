// Tạo phần tử HTML. Chữ luôn đi qua text node, nên tên hay wishlist chứa mã HTML chỉ hiện ra như chữ.
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === false || value == null) continue;
    if (key.startsWith('on')) el[key] = value;
    else if (key === 'class') el.className = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat(Infinity).filter((c) => c != null && c !== false));
  return el;
}

/** Chỉ dùng cho hình vẽ viết sẵn trong mã nguồn, không đưa dữ liệu người dùng vào đây. */
export function drawing(markup) {
  const t = document.createElement('template');
  t.innerHTML = markup.trim();
  return t.content.firstElementChild;
}

const HANDLERS = ['onclick', 'oninput'];

/**
 * Sửa `old` cho giống `next` mà không thay phần tử, nên ô đang gõ, chỗ đang cuộn và hiệu ứng chuyển màu còn nguyên.
 * Chỉ dùng cho màn hình được vẽ lại từ đầu mỗi lần, không giữ tham chiếu tới phần tử nào.
 */
export function morph(old, next) {
  if (old.nodeType !== next.nodeType || old.nodeName !== next.nodeName) { old.replaceWith(next); return; }
  if (old.nodeType === Node.TEXT_NODE) {
    if (old.data !== next.data) old.data = next.data;
    return;
  }
  for (const { name } of [...old.attributes]) if (!next.hasAttribute(name)) old.removeAttribute(name);
  for (const { name, value } of next.attributes) if (old.getAttribute(name) !== value) old.setAttribute(name, value);
  for (const key of HANDLERS) old[key] = next[key];
  if (old.nodeName === 'INPUT' && old !== document.activeElement && old.value !== next.value) old.value = next.value;

  const from = [...old.childNodes];
  const to = [...next.childNodes];
  to.forEach((child, i) => { if (from[i]) morph(from[i], child); else old.append(child); });
  from.slice(to.length).forEach((child) => child.remove());
}
