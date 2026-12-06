function harnessWebLink(value) {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}

const harnessMarkdown = window.markdownit?.({ html: false, breaks: true, linkify: true });
if (harnessMarkdown) {
  harnessMarkdown.validateLink = value => Boolean(harnessWebLink(value));
  harnessMarkdown.renderer.rules.image = (tokens, index, options, env, renderer) => {
    const alt = renderer.renderInlineAsText(tokens[index].children, options, env);
    return '<span>' + harnessMarkdown.utils.escapeHtml(alt) + '</span>';
  };
}

function renderHarnessMarkdown(element, source) {
  if (harnessMarkdown) element.innerHTML = harnessMarkdown.render(source || '');
  else element.textContent = source || '';
}
