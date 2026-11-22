import { useEffect, useRef, type RefObject } from 'react';
import { PARALLAX_OFFSET_RATIO, STACK_TRANSITION_DURATION_MS } from '../constants/stack-transition.constant.js';
import { useNavLockStore } from '../stores/nav-lock.state.js';

/**
 * 손을 뗀 뒤 전환이 끝났다고 보는 시간 (ms)
 * transitionend가 오지 않는 경우(이미 목표 위치, 화면 detach 등)에도 결과를 전달하기 위한 fallback입니다.
 */
const SETTLE_FALLBACK_MS = STACK_TRANSITION_DURATION_MS + 100;

/**
 * 스와이프 제스처 판단 임계값
 */
const VELOCITY_THRESHOLD = 200; // 플릭으로 인정할 최소 속도 (px/s)
const MIN_FLICK_DISPLACEMENT = 5; // 플릭으로 인정할 최소 이동 거리 (px)
const DRAG_THRESHOLD_RATIO = 0.35; // 드래그로 인정할 최소 비율 (화면 너비 대비)
const STALE_VELOCITY_MS = 80; // 마지막 이동 후 이 시간이 지나 릴리즈하면 플릭으로 보지 않음

type UseSpringSwipeBackArgs = {
  paperRef: RefObject<HTMLDivElement>;
  edgeRef: RefObject<HTMLDivElement>;
  dimRef?: RefObject<HTMLDivElement | null>;
  preventSwipeBack: boolean;
  onSwipeStart?: () => void;
  onSwipeEnd?: (args: { swiped: boolean }) => void;
  onTransitionEnd?: (args: { swiped: boolean }) => void;
};

/**
 * 화면(AppScreen) 바로 아래 화면의 paper 요소를 반환합니다.
 * basicRendererPlugin은 스택 순서대로 형제 요소를 렌더링하므로 previousElementSibling이 곧 이전 화면입니다.
 * replace로 나가는 중인 화면(data-stackflow-kit-exiting)은 건너뜁니다. 그 화면은 곧 사라지고 그 아래가 남습니다.
 */
export function getBackgroundPaper($screen: Element | null): HTMLElement | null {
  let previousScreen = $screen?.previousElementSibling;
  while (previousScreen?.hasAttribute('data-stackflow-kit-exiting')) {
    previousScreen = previousScreen.previousElementSibling;
  }
  if (previousScreen?.getAttribute('data-stackflow-component-name') !== 'AppScreen') return null;
  return previousScreen.querySelector<HTMLElement>(':scope > .stackflow-kit-screen__paper');
}

type SwipeCallbacks = Pick<UseSpringSwipeBackArgs, 'onSwipeStart' | 'onSwipeEnd' | 'onTransitionEnd'>;

/**
 * 스와이프 백 훅
 *
 * 드래그 중에는 손가락을 그대로 따라가고, 손을 떼면 버튼 pop과 같은 CSS transition(화면이 넣어 둔 전환 설정)으로
 * 끝까지 가거나 원위치로 돌아갑니다. 손을 뗀 뒤를 JS(rAF)로 그리지 않으므로 WebView가 rAF를 30fps로 낮춰도
 * pop처럼 컴포지터에서 매끄럽게 움직입니다.
 *
 * 네비게이션 락과의 관계 (스와이프 = 버튼 pop 요구사항의 핵심):
 * - 제스처 시작 시 락이 잡혀 있으면 제스처 자체를 시작하지 않습니다.
 * - 커밋 판정 시에도 락을 재확인하여, 제스처 도중 다른 네비게이션이
 *   시작됐다면 커밋 대신 원위치로 복귀합니다.
 *
 * @param paperRef - 메인 콘텐츠 영역의 ref
 * @param edgeRef - 스와이프 제스처 감지 영역의 ref (왼쪽 가장자리)
 * @param dimRef - 뒷 페이지를 덮는 dim의 ref (스와이프 진행에 따라 옅어짐)
 * @param preventSwipeBack - 스와이프 백 비활성화 여부
 * @param onSwipeStart - 스와이프 시작 시 호출되는 콜백
 * @param onSwipeEnd - 스와이프 종료 시 호출되는 콜백
 * @param onTransitionEnd - 애니메이션 완료 시 호출되는 콜백
 */
export function useSpringSwipeBack({
  paperRef,
  edgeRef,
  dimRef,
  preventSwipeBack,
  onSwipeStart,
  onSwipeEnd,
  onTransitionEnd,
}: UseSpringSwipeBackArgs) {
  /**
   * 콜백 함수들을 ref로 관리하여 최신 값을 유지하면서도
   * 의존성 배열 문제를 방지합니다.
   */
  const callbacksRef = useRef<SwipeCallbacks>({
    onSwipeStart,
    onSwipeEnd,
    onTransitionEnd,
  });

  useEffect(() => {
    callbacksRef.current = { onSwipeStart, onSwipeEnd, onTransitionEnd };
  }, [onSwipeStart, onSwipeEnd, onTransitionEnd]);

  useEffect(() => {
    const $paper = paperRef.current;
    const $edge = edgeRef.current;
    const $dim = dimRef?.current ?? null;

    if (preventSwipeBack || !$paper || !$edge) return;

    // 스와이프 중 'none'으로 덮은 전환을 ''로 지우면 화면이 넣어 둔 전환 설정까지 사라져
    // 다음 버튼 pop이 다른 시간·곡선으로 움직인다. 처음 값을 기억해 되돌린다.
    const paperTransition = $paper.style.transition;
    const dimTransition = $dim?.style.transition ?? '';

    // 터치 이벤트 상태
    let activeTouchId: number | null = null; // 제스처를 소유한 터치 (멀티터치 간섭 방지)
    let startX: number | null = null;
    let startY: number | null = null;
    let isHorizontalSwipe: boolean | null = null;
    let lastTouchX: number | null = null;
    let lastTouchTime: number | null = null;

    let velocity = 0; // 손가락 속도 (px/s, 플릭 판정용)
    let isSwiped = false; // 스와이프 완료 여부

    // 손을 뗀 뒤 전환 대기 상태 (null이면 대기 중 아님)
    let settleTimeoutId: ReturnType<typeof setTimeout> | null = null;
    let onSettleEnd: ((e: TransitionEvent) => void) | null = null;

    // 스와이프 시작(onSwipeStart 발화)부터 onTransitionEnd 전달까지 true.
    // 훅이 도중에 내려가도 cleanup에서 결과를 반드시 전달하기 위한 플래그.
    let inFlight = false;

    // 제스처 시작 시점에 한 번 조회해 캐싱 (매 프레임 DOM 탐색/레이아웃 읽기 방지)
    let bgPaper: HTMLElement | null = null;
    // 뒷 페이지의 평상시 위치(패럴랙스)와 전환 설정. 스와이프가 끝나면 지우지 않고 이 값으로 되돌린다.
    let bgTransform = '';
    let bgTransition = '';
    let paperWidth = 0;

    /** 이 제스처를 소유한 터치를 찾음 */
    const getActiveTouch = (touches: TouchList) => {
      for (let i = 0; i < touches.length; i += 1) {
        if (touches[i].identifier === activeTouchId) return touches[i];
      }
      return null;
    };

    const resetTouchState = () => {
      activeTouchId = null;
      startX = null;
      startY = null;
      lastTouchX = null;
      lastTouchTime = null;
      isHorizontalSwipe = null;
    };

    /**
     * 드래그 위치를 화면에 그린다
     */
    const render = (renderX: number) => {
      // 폭이 0이면(전이 중 detach 등) NaN transform을 만들지 않도록 스킵
      if (!paperWidth) return;

      const ratio = renderX / paperWidth;

      // Top Card (메인 콘텐츠 영역) 위치 업데이트
      $paper.style.transform = `translate3d(${renderX}px, 0, 0)`;
      $paper.style.transition = 'none';

      // dim은 앞 페이지가 빠지는 만큼 옅어진다
      if ($dim) {
        $dim.style.opacity = String(1 - Math.min(1, ratio));
        $dim.style.transition = 'none';
      }

      // Background Card (뒷 페이지) 패럴랙스 효과 적용
      if (bgPaper) {
        // ratio에 따라 -parallaxOffset에서 0 사이로 이동
        const parallaxOffset = PARALLAX_OFFSET_RATIO * paperWidth;
        const parallaxX = -parallaxOffset + parallaxOffset * ratio;
        const clampedX = Math.min(0, Math.max(-parallaxOffset, parallaxX));
        bgPaper.style.transform = `translate3d(${clampedX}px, 0, 0)`;
        bgPaper.style.transition = 'none';
      }
    };

    const stopSettling = () => {
      if (settleTimeoutId !== null) clearTimeout(settleTimeoutId);
      if (onSettleEnd) $paper.removeEventListener('transitionend', onSettleEnd);
      settleTimeoutId = null;
      onSettleEnd = null;
    };

    /**
     * 손을 뗀 뒤 버튼 pop과 같은 전환으로 끝 위치까지 보낸다
     * 커밋이면 앞 페이지는 화면 밖, dim은 0, 뒷 페이지는 제자리로. 취소면 셋 다 평상시 값으로.
     * 전환 설정을 먼저 되돌리고 같은 프레임에 목표 값을 넣어, 브라우저가 그 전환으로 움직이게 한다.
     */
    const settle = () => {
      const swiped = isSwiped;
      $paper.style.transition = paperTransition;
      $paper.style.transform = swiped ? 'translate3d(100%, 0, 0)' : '';
      if ($dim) {
        $dim.style.transition = dimTransition;
        $dim.style.opacity = swiped ? '0' : '';
      }
      if (bgPaper) {
        bgPaper.style.transition = bgTransition;
        bgPaper.style.transform = swiped ? '' : bgTransform;
      }

      const finish = () => {
        stopSettling();
        inFlight = false;
        if (swiped) Promise.resolve().then(() => callbacksRef.current.onTransitionEnd?.({ swiped: true }));
        else callbacksRef.current.onTransitionEnd?.({ swiped: false });
      };
      onSettleEnd = e => {
        if (e.target === $paper && e.propertyName === 'transform') finish();
      };
      $paper.addEventListener('transitionend', onSettleEnd);
      settleTimeoutId = setTimeout(finish, SETTLE_FALLBACK_MS);
    };

    const resetDim = () => {
      if (!$dim) return;
      $dim.style.opacity = '';
      $dim.style.transition = dimTransition;
    };

    /**
     * 인라인 스타일 정리 (이동량 없는 무효 제스처)
     * 입력 잠금이 필요 이상으로 유지되지 않도록 전환을 기다리지 않고 바로 결과를 전달합니다.
     */
    const cleanStyles = () => {
      stopSettling();
      $paper.style.transform = '';
      $paper.style.transition = paperTransition;
      resetDim();
      if (bgPaper) {
        bgPaper.style.transition = bgTransition;
        bgPaper.style.transform = bgTransform;
      }

      inFlight = false;
      callbacksRef.current.onTransitionEnd?.({ swiped: false });
    };

    /**
     * 터치 시작 이벤트 핸들러
     */
    const onTouchStart = (e: TouchEvent) => {
      // 커밋된 스와이프가 끝 위치로 가는 중이면 새 터치가 pop을 취소시키지 않도록 무시
      if (settleTimeoutId !== null && isSwiped) return;

      // 이미 제스처가 진행 중이면 추가 손가락 무시
      if (activeTouchId !== null) return;

      // 다른 네비게이션(버튼 pop/push 등)이 락을 잡고 있으면 제스처를 시작하지 않음
      // — 버튼 pop과 동일한 가드
      if (useNavLockStore.getState().locked) return;

      // 원위치로 돌아가는 중인 취소 전환은 새 제스처가 이어받음
      stopSettling();

      const touch = e.changedTouches[0];
      activeTouchId = touch.identifier;
      startX = touch.clientX;
      startY = touch.clientY;
      lastTouchX = startX;
      lastTouchTime = Date.now();

      velocity = 0;
      isSwiped = false;
      isHorizontalSwipe = null;

      bgPaper = getBackgroundPaper($paper.closest('[data-stackflow-component-name="AppScreen"]'));
      // 취소 전환을 이어받은 제스처는 이미 덮어쓴 값을 다시 저장하지 않는다
      if (bgPaper && !inFlight) {
        bgTransform = bgPaper.style.transform;
        bgTransition = bgPaper.style.transition;
      }
      paperWidth = $paper.clientWidth;
    };

    /**
     * 터치 이동 이벤트 핸들러
     * 수평 스와이프 감지, 속도 계산, 화면 업데이트
     */
    const onTouchMove = (e: TouchEvent) => {
      const touch = getActiveTouch(e.touches);
      if (!touch || startX === null || startY === null || lastTouchX === null || lastTouchTime === null) return;

      const currTime = Date.now();
      const touchX = touch.clientX;
      const touchY = touch.clientY;
      const dx = touchX - startX;
      const dy = touchY - startY;

      // 수평/수직 스와이프 방향 판단 (5px 이상 이동 시 결정)
      if (isHorizontalSwipe === null) {
        if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 5) {
          isHorizontalSwipe = true;
          inFlight = true;
          // 판정 거리만큼 화면이 한 번에 튀지 않도록 판정 지점부터 따라간다
          startX = touchX;
          callbacksRef.current.onSwipeStart?.();
        } else if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 5) {
          isHorizontalSwipe = false;
        }
      }

      if (isHorizontalSwipe !== true) return;

      // 속도 계산 (지수 이동 평균) — 왼쪽 이동 중에도 갱신해 stale velocity 방지
      const dt = (currTime - lastTouchTime) / 1000;
      if (dt > 0) {
        velocity = velocity * 0.1 + ((touchX - lastTouchX) / dt) * 0.9;
      }
      lastTouchX = touchX;
      lastTouchTime = currTime;

      // 시작점 왼쪽으로는 끌리지 않도록 클램프. rAF를 기다리지 않고 바로 써서 손가락과의 지연을 줄인다
      // (WebView가 rAF를 낮추면 한 프레임 대기가 33ms가 된다. 같은 프레임의 여러 쓰기는 브라우저가 합친다)
      render(Math.max(0, touchX - startX));
    };

    /**
     * 터치 종료 이벤트 핸들러
     * 속도와 드래그 거리를 기반으로 스와이프 성공 여부 판단 후 pop과 같은 전환으로 마무리
     */
    const onTouchEnd = (e: TouchEvent) => {
      const touch = getActiveTouch(e.changedTouches);
      if (!touch) return; // 다른 손가락의 종료는 무시

      // 수평 스와이프로 판정된 적 없으면 정리만 하고 종료
      // (취소 전환을 이어받은 탭이었다면 cleanStyles로 원위치 복구)
      if (isHorizontalSwipe !== true || startX === null || lastTouchX === null) {
        resetTouchState();
        if (inFlight) cleanStyles();
        return;
      }

      // 멈춘 채로 릴리즈했다면 마지막 이동 속도는 무효 (native 플릭 의미론)
      if (lastTouchTime !== null && Date.now() - lastTouchTime > STALE_VELOCITY_MS) {
        velocity = 0;
      }

      // 플릭 판단: 속도가 임계값을 넘고 최소 이동 거리를 넘으면 플릭으로 인정
      const displacement = lastTouchX - startX;
      const ratio = paperWidth > 0 ? displacement / paperWidth : 0;
      const isFlick = velocity > VELOCITY_THRESHOLD && displacement > MIN_FLICK_DISPLACEMENT;

      // 드래그 판단: 화면 너비의 일정 비율 이상 드래그하면 성공으로 인정
      const isDrag = ratio > DRAG_THRESHOLD_RATIO;

      // 커밋 직전에 락 재확인: 제스처 도중 다른 네비게이션이 시작됐다면 커밋하지 않음
      isSwiped = (isFlick || isDrag) && !useNavLockStore.getState().locked;

      callbacksRef.current.onSwipeEnd?.({ swiped: isSwiped });
      resetTouchState();

      // 이동량이 없는 무효 제스처는 전환 없이 즉시 정리 (입력 잠금 최소화)
      if (!isSwiped && displacement <= 0) {
        cleanStyles();
        return;
      }

      settle();
    };

    /**
     * 터치 취소 이벤트 핸들러 (전화 수신, OS 제스처 등 시스템 인터럽트)
     * 네이티브 의미론에 따라 커밋하지 않고 항상 원위치로 복귀합니다.
     */
    const onTouchCancel = (e: TouchEvent) => {
      const touch = getActiveTouch(e.changedTouches);
      if (!touch) return;

      const wasActive = isHorizontalSwipe === true;
      resetTouchState();

      if (!wasActive) {
        if (inFlight) cleanStyles();
        return;
      }

      callbacksRef.current.onSwipeEnd?.({ swiped: false });

      isSwiped = false;
      settle();
    };

    // 터치 이벤트 리스너 등록 (passive: true로 스크롤 성능 최적화)
    $edge.addEventListener('touchstart', onTouchStart, { passive: true });
    $edge.addEventListener('touchmove', onTouchMove, { passive: true });
    $edge.addEventListener('touchend', onTouchEnd, { passive: true });
    $edge.addEventListener('touchcancel', onTouchCancel, { passive: true });

    // 클린업 함수
    return () => {
      $edge.removeEventListener('touchstart', onTouchStart);
      $edge.removeEventListener('touchmove', onTouchMove);
      $edge.removeEventListener('touchend', onTouchEnd);
      $edge.removeEventListener('touchcancel', onTouchCancel);

      stopSettling();

      /**
       * 스와이프/마무리 전환 도중 훅이 내려가는 경우:
       * 인라인 스타일을 정리하고 보류 중인 결과를 반드시 전달합니다.
       * (커밋된 스와이프의 pop 유실·터치 차단 오버레이 잔존 방지.
       *  pop 실행 여부는 StackScreen이 락 토큰 소유를 확인해 결정합니다.)
       */
      if (inFlight) {
        $paper.style.transform = '';
        $paper.style.transition = paperTransition;
        resetDim();
        if (bgPaper) {
          bgPaper.style.transform = isSwiped ? '' : bgTransform;
          bgPaper.style.transition = bgTransition;
        }
        callbacksRef.current.onTransitionEnd?.({ swiped: isSwiped });
      }
    };
  }, [preventSwipeBack, paperRef, edgeRef, dimRef]);
}
