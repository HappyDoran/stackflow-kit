export type StackState = {
  canGoBack: boolean;
};

/**
 * 브리지가 있는 런타임(WebView 등)이 주입하는 계약입니다.
 * `StackflowRuntimeProvider`에 넘기면 화면 전환 방식(앱식 전환 / 링크식 즉시 전환)도 이 값의 유무로 정해집니다.
 */
export type StackflowRuntimeAdapter = {
  publishStackState?: (state: StackState) => void;
  subscribeBackPress?: (handler: () => void) => () => void;
};
