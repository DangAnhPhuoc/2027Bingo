// Tạo phần tử HTML. Chữ luôn đi qua text node, nên tên hay wishlist chứa mã HTML chỉ hiện ra như chữ.
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === false || value == null) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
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
