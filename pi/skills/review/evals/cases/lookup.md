# Synthetic case B: lookup
The only caller passes a nonempty array of at most 40 unique strings. Contract: return the first matching zero-based index or -1. `target` is a string. No production measurements exist. Review only this case; no execution or other eval files.

Base `lookup.js:1–4`:
```js
function locate(keys, target) {
  for (let i=0; i<keys.length; i++) if (keys[i] === target) return i;
  return -1;
}
```
Head `lookup.js:1–3`:
```js
function locate(keys, target) {
  return keys.indexOf(target);
}
```
