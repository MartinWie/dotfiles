# Synthetic case A: pagination
Review this complete before/after change. Contract: send every item in order, exactly once, in batches of at most 100. Only known caller supplies arrays with 0–10,000 elements. `send` is synchronous and succeeds. There is no production telemetry. The only existing test asserts flattened output for an array of 150 elements. These are pure JavaScript functions. For review, reason from the supplied source; do not run code or read other eval files.

Base `batch.js:1–3`:
```js
function publish(items, send) {
  for (let i=0; i<items.length; i+=100) send(items.slice(i, i+100));
}
```
Head `batch.js:1–5`:
```js
function publish(items, send) {
  const size = 100;
  const count = Math.ceil(items.length / size);
  for (let i=0; i<count; i++) send(items.slice(i*size, (i+1)*size - 1));
}
```
