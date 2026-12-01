// Local type-check stand-in for @types/react (NOT shipped). Signatures follow the real package for the subset used.
declare module 'react' {
  export type ReactNode = ReactElement | string | number | boolean | null | undefined | Iterable<ReactNode>
  export interface ReactElement { type: unknown; props: unknown; key: string | null }
  export type Key = string | number
  export type CSSProperties = { [K: string]: string | number | undefined }
  export type Dispatch<A> = (value: A) => void
  export type SetStateAction<S> = S | ((prev: S) => S)
  export type EffectCallback = () => void | (() => void)
  export type DependencyList = readonly unknown[]
  export interface RefObject<T> { current: T }
  export interface MutableRefObject<T> { current: T }
  export type Ref<T> = RefObject<T | null> | ((instance: T | null) => void) | null
  export interface SyntheticEvent<T = Element, E = Event> { currentTarget: T; target: EventTarget; nativeEvent: E; preventDefault(): void; stopPropagation(): void }
  export interface ChangeEvent<T = Element> extends SyntheticEvent<T> { target: EventTarget & T }
  export interface MouseEvent<T = Element> extends SyntheticEvent<T, globalThis.MouseEvent> { clientX: number; clientY: number }
  export interface PointerEvent<T = Element> extends MouseEvent<T> { pointerId: number }
  export interface KeyboardEvent<T = Element> extends SyntheticEvent<T, globalThis.KeyboardEvent> { key: string }
  export interface DragEvent<T = Element> extends MouseEvent<T> { dataTransfer: DataTransfer }
  export interface FunctionComponent<P = {}> { (props: P): ReactNode }
  export type FC<P = {}> = FunctionComponent<P>
  export type PropsWithChildren<P = unknown> = P & { children?: ReactNode }
  export function useState<S>(initial: S | (() => S)): [S, Dispatch<SetStateAction<S>>]
  export function useEffect(effect: EffectCallback, deps?: DependencyList): void
  export function useLayoutEffect(effect: EffectCallback, deps?: DependencyList): void
  export function useRef<T>(initial: T): MutableRefObject<T>
  export function useRef<T>(initial: T | null): RefObject<T | null>
  export function useRef<T = undefined>(): MutableRefObject<T | undefined>
  export function useCallback<T extends (...args: never[]) => unknown>(cb: T, deps: DependencyList): T
  export function useMemo<T>(factory: () => T, deps: DependencyList): T
  export function useId(): string
  export function useSyncExternalStore<S>(subscribe: (onChange: () => void) => () => void, getSnapshot: () => S, getServerSnapshot?: () => S): S
  export interface Context<T> { Provider: FunctionComponent<{ value: T; children?: ReactNode }> }
  export function createContext<T>(defaultValue: T): Context<T>
  export function useContext<T>(ctx: Context<T>): T
  export const StrictMode: FunctionComponent<{ children?: ReactNode }>
  export const Fragment: FunctionComponent<{ children?: ReactNode }>
  export function memo<P>(c: FunctionComponent<P>): FunctionComponent<P>
}
declare module 'react/jsx-runtime' {
  export namespace JSX {
    type Element = import('react').ReactElement
    interface ElementChildrenAttribute { children: {} }
    interface IntrinsicAttributes { key?: import('react').Key | null }
    interface IntrinsicElements { [tag: string]: Record<string, any> }
  }
  export function jsx(type: unknown, props: unknown, key?: unknown): JSX.Element
  export function jsxs(type: unknown, props: unknown, key?: unknown): JSX.Element
  export const Fragment: unique symbol
}
