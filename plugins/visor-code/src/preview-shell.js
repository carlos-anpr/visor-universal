window.addEventListener('message', event => {
  if (event.source !== window.parent || event.data?.type !== 'uvcode-preview' || typeof event.data.html !== 'string') return;
  const frame = document.createElement('iframe');
  frame.title = 'Documento aislado';
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.referrerPolicy = 'no-referrer';
  frame.srcdoc = event.data.html;
  document.body.replaceChildren(frame);
});
