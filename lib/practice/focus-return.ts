type ReturnEvent = Pick<
  KeyboardEvent,
  | "key"
  | "defaultPrevented"
  | "repeat"
  | "isComposing"
  | "keyCode"
  | "altKey"
  | "ctrlKey"
  | "metaKey"
  | "shiftKey"
>

export function freshReturn(event: ReturnEvent) {
  return (
    event.key === "Enter" &&
    !event.defaultPrevented &&
    !event.repeat &&
    !event.isComposing &&
    event.keyCode !== 229 &&
    !event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey
  )
}

const nativeControl =
  "button,a,input,select,textarea,summary,[contenteditable],[role=button],[role=menuitem],[role=combobox]"

export function focusReturn(
  event: ReturnEvent & {
    target: { closest(selector: string): unknown } | null
  },
  state: { settings: boolean; complete: boolean; hasNext: boolean }
) {
  return (
    !state.settings &&
    state.complete &&
    state.hasNext &&
    freshReturn(event) &&
    !event.target?.closest(nativeControl)
  )
}
