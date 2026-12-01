'use client';

import { createContext, useContext, type ReactNode } from 'react';
import type { StackflowRuntimeAdapter } from './stackflow-runtime-adapter.js';

/**
 * undefined: Provider 없음(이전 버전과 같은 앱식 전환), null: 일반 브라우저, 객체: host runtime(WebView 등)
 */
const StackflowRuntimeContext = createContext<StackflowRuntimeAdapter | null | undefined>(undefined);

export type StackflowRuntimeProviderProps = {
  /** host runtime(WebView 등) 안이면 그 adapter, 일반 브라우저면 null */
  adapter: StackflowRuntimeAdapter | null;
  children?: ReactNode;
};

/**
 * 화면 전환 방식을 runtime으로 정합니다. 소비자는 runtime 판별만 하고 규칙은 이 패키지가 소유합니다.
 *
 * - adapter가 있으면 StackFlow 전환(슬라이드·dim·swipe-back)과 host back·stack state 연동을 씁니다.
 * - null이면 링크처럼 즉시 바꿉니다. 모바일 브라우저의 뒤로 제스처는 막을 수 없고 브라우저가 자체 전환을 그리므로
 *   앱식 슬라이드·swipe-back을 겹치지 않습니다.
 *
 * `stackflow()`가 만든 `<Stack>`을 감싸야 activity의 `useStackNavigation`까지 닿습니다.
 */
export function StackflowRuntimeProvider({ adapter, children }: StackflowRuntimeProviderProps) {
  return <StackflowRuntimeContext.Provider value={adapter}>{children}</StackflowRuntimeContext.Provider>;
}

export const useStackflowRuntimeAdapter = () => useContext(StackflowRuntimeContext);

/** 일반 브라우저(Provider에 null)면 true. 전환·dim·swipe-back을 끄고 action을 animate: false로 보냅니다. */
export const useInstantTransition = () => useContext(StackflowRuntimeContext) === null;
