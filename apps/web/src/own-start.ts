/**
 * Import this before any control. After Back to a page that is loaded anew, or in a reopened tab, the browser puts the values from before into the
 * controls, and none of them says that it changed. It goes by their order, which presets and sizes change, so one can even get the value of another.
 * Without this callback, the browser leaves them alone, and they show what the kept collage has.
 */
const { define } = customElements;
customElements.define = function (name, element, options) {
  Object.defineProperty(element.prototype, "formStateRestoreCallback", { value: undefined });
  define.call(this, name, element, options);
};

export {};
