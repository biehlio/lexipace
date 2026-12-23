import assert from "node:assert/strict"
import { test } from "node:test"
import { focusReturn } from "../lib/practice/focus-return.ts"

const ready = { settings: false, complete: true, hasNext: true }
const enter = {
  key: "Enter",
  defaultPrevented: false,
  repeat: false,
  isComposing: false,
  keyCode: 13,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  target: null,
}

test("only a fresh unmodified Return on completed Focus reading with a next passage continues", () => {
  assert.equal(focusReturn(enter, ready), true)
  for (const state of [
    { settings: true },
    { complete: false },
    { hasNext: false },
  ])
    assert.equal(focusReturn(enter, { ...ready, ...state }), false)
  for (const key of [
    "defaultPrevented",
    "repeat",
    "isComposing",
    "altKey",
    "ctrlKey",
    "metaKey",
    "shiftKey",
  ])
    assert.equal(focusReturn({ ...enter, [key]: true }, ready), false)
  assert.equal(focusReturn({ ...enter, keyCode: 229 }, ready), false)
  assert.equal(focusReturn({ ...enter, key: "Escape" }, ready), false)
  for (const tag of [
    "button",
    "a",
    "input",
    "select",
    "textarea",
    "summary",
    "[contenteditable]",
  ])
    assert.equal(
      focusReturn(
        {
          ...enter,
          target: {
            closest: (selector) =>
              selector.split(",").includes(tag) ? {} : null,
          },
        },
        ready
      ),
      false
    )
})
