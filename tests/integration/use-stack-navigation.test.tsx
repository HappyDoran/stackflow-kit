/**
 * @jest-environment jsdom
 */
import { StackflowRuntimeProvider, type StackflowRuntimeAdapter, useStackNavigation } from '@happydoran/stackflow-kit';
import { navigationLock } from '@happydoran/stackflow-kit/navigation-lock';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
// silent 락은 스와이프 커밋 전용 내부 계약이라 public export가 아닌 소스를 직접 본다.
import { useNavLockStore } from '../../src/stores/nav-lock.state.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockActions = {
  pop: jest.fn(),
  push: jest.fn(),
  replace: jest.fn(),
};

let mockStack = {
  globalTransitionState: 'idle',
  activities: [{ name: 'HomeActivity', transitionState: 'enter-done' }],
};

jest.mock('@stackflow/react', () => ({
  useActions: () => mockActions,
  useStack: () => mockStack,
}));

let navigation: ReturnType<typeof useStackNavigation>;
let renderCount = 0;

function Harness() {
  renderCount += 1;
  navigation = useStackNavigation();
  return null;
}

describe('useStackNavigation', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    jest.clearAllMocks();
    navigationLock.release();
    mockStack = {
      globalTransitionState: 'idle',
      activities: [{ name: 'HomeActivity', transitionState: 'enter-done' }],
    };
    container = document.createElement('div');
    root = createRoot(container);
    act(() => root.render(<Harness />));
  });

  afterEach(() => {
    act(() => root.unmount());
    navigationLock.release();
  });

  it('같은 렌더 사이클의 연속 push는 첫 action만 실행한다', () => {
    act(() => {
      navigation.push('BodyAnalysisGuideActivity');
      navigation.push('BodyAnalysisMeasureActivity');
    });

    expect(mockActions.push).toHaveBeenCalledTimes(1);
    expect(mockActions.push).toHaveBeenCalledWith('BodyAnalysisGuideActivity', {}, undefined);
  });

  it('root activity에서는 pop을 실행하거나 lock을 잡지 않는다', () => {
    act(() => navigation.pop());

    expect(mockActions.pop).not.toHaveBeenCalled();
    expect(navigationLock.isLocked()).toBe(false);
  });

  it('StackFlow 전이 중에는 새로운 action을 실행하지 않는다', () => {
    mockStack = { ...mockStack, globalTransitionState: 'transitioning' };
    act(() => root.render(<Harness />));

    act(() => navigation.replace('BodyAnalysisGuideActivity'));

    expect(mockActions.replace).not.toHaveBeenCalled();
    expect(navigation.isTransitioning).toBe(true);
  });

  it('replaceTab은 exit activity를 제외한 depth를 정리하고 animate 없이 교체한다', () => {
    mockStack = {
      globalTransitionState: 'idle',
      activities: [
        { name: 'HomeActivity', transitionState: 'enter-done' },
        { name: 'BodyAnalysisGuideActivity', transitionState: 'enter-done' },
        { name: 'BodyAnalysisMeasureActivity', transitionState: 'exit-active' },
      ],
    };
    act(() => root.render(<Harness />));

    act(() => navigation.replaceTab('HomeActivity', { guest: true }));

    expect(mockActions.pop).toHaveBeenCalledWith(1, { animate: false });
    expect(mockActions.replace).toHaveBeenCalledWith('HomeActivity', { guest: true }, { animate: false });
  });

  it('silent 락은 네비게이션을 막지만 구독 화면을 다시 렌더링하지 않는다', () => {
    const before = renderCount;
    act(() => {
      useNavLockStore.getState().lock({ silent: true });
    });

    expect(renderCount).toBe(before);
    expect(navigation.isTransitioning).toBe(false);
    act(() => navigation.push('BodyAnalysisGuideActivity'));
    expect(mockActions.push).not.toHaveBeenCalled();
  });

  it('일반 락은 전이 중으로 표시한다', () => {
    act(() => {
      useNavLockStore.getState().lock();
    });

    expect(navigation.isTransitioning).toBe(true);
  });
});

describe('useStackNavigation 일반 브라우저(Provider adapter null)', () => {
  let container: HTMLDivElement;
  let root: Root;
  let frames: FrameRequestCallback[];
  const originalRaf = window.requestAnimationFrame;
  const flushFrames = () =>
    act(() => {
      const pending = frames;
      frames = [];
      pending.forEach((callback) => callback(0));
    });
  const render = (adapter: StackflowRuntimeAdapter | null) =>
    act(() =>
      root.render(
        <StackflowRuntimeProvider adapter={adapter}>
          <Harness />
        </StackflowRuntimeProvider>
      )
    );

  beforeEach(() => {
    jest.clearAllMocks();
    navigationLock.release();
    frames = [];
    window.requestAnimationFrame = (callback) => frames.push(callback);
    mockStack = {
      globalTransitionState: 'idle',
      activities: [
        { name: 'HomeActivity', transitionState: 'enter-done' },
        { name: 'DetailActivity', transitionState: 'enter-done' },
      ],
    };
    container = document.createElement('div');
    root = createRoot(container);
    render(null);
  });

  afterEach(() => {
    act(() => root.unmount());
    window.requestAnimationFrame = originalRaf;
    navigationLock.release();
  });

  it('push·replace·pop을 animate: false로 보낸다', () => {
    act(() => navigation.push('DetailActivity', { id: 1 }, { animate: true }));
    flushFrames();
    act(() => navigation.replace('DetailActivity'));
    flushFrames();
    act(() => navigation.pop());

    expect(mockActions.push).toHaveBeenCalledWith('DetailActivity', { id: 1 }, { animate: false });
    expect(mockActions.replace).toHaveBeenCalledWith('DetailActivity', {}, { animate: false });
    expect(mockActions.pop).toHaveBeenCalledWith({ animate: false });
  });

  it('같은 프레임 연타는 막고, 다음 프레임 클릭은 삼키지 않는다', () => {
    act(() => {
      navigation.push('DetailActivity');
      navigation.push('OtherActivity');
    });
    expect(mockActions.push).toHaveBeenCalledTimes(1);
    expect(navigationLock.isLocked()).toBe(true);

    flushFrames();
    expect(navigationLock.isLocked()).toBe(false);
    act(() => navigation.push('OtherActivity'));

    expect(mockActions.push).toHaveBeenCalledTimes(2);
    expect(mockActions.push).toHaveBeenLastCalledWith('OtherActivity', {}, { animate: false });
  });

  it('adapter가 있으면 options를 바꾸지 않는다', () => {
    render({});
    act(() => navigation.push('DetailActivity'));

    expect(mockActions.push).toHaveBeenCalledWith('DetailActivity', {}, undefined);
  });
});

describe('useStackNavigation.popTo', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    jest.clearAllMocks();
    navigationLock.release();
    mockStack = {
      globalTransitionState: 'idle',
      activities: [
        { name: 'HomeActivity', transitionState: 'enter-done' },
        { name: 'ListActivity', transitionState: 'enter-done' },
        { name: 'DetailActivity', transitionState: 'enter-done' },
        { name: 'EditActivity', transitionState: 'enter-done' },
        { name: 'ClosingActivity', transitionState: 'exit-active' },
      ],
    };
    container = document.createElement('div');
    root = createRoot(container);
    act(() => root.render(<Harness />));
  });

  afterEach(() => {
    act(() => root.unmount());
    navigationLock.release();
  });

  it('exit 중인 화면을 빼고 대상까지 한 번의 pop으로 닫는다', () => {
    act(() => navigation.popTo('ListActivity'));

    expect(mockActions.pop).toHaveBeenCalledTimes(1);
    expect(mockActions.pop).toHaveBeenCalledWith(2, undefined);
    expect(navigationLock.isLocked()).toBe(true);
  });

  it('같은 이름이 여러 번 있으면 가장 위의 것까지 닫는다', () => {
    mockStack = {
      ...mockStack,
      activities: [
        { name: 'ListActivity', transitionState: 'enter-done' },
        { name: 'ListActivity', transitionState: 'enter-done' },
        { name: 'DetailActivity', transitionState: 'enter-done' },
      ],
    };
    act(() => root.render(<Harness />));
    act(() => navigation.popTo('ListActivity'));

    expect(mockActions.pop).toHaveBeenCalledWith(1, undefined);
  });

  it('스택에 없으면 params로 replaceTab한다', () => {
    act(() => navigation.popTo('MyPageActivity', { tab: 'closet' }));

    expect(mockActions.pop).toHaveBeenCalledWith(3, { animate: false });
    expect(mockActions.replace).toHaveBeenCalledWith('MyPageActivity', { tab: 'closet' }, { animate: false });
  });

  it('대상이 이미 맨 위면 아무것도 하지 않는다', () => {
    act(() => navigation.popTo('EditActivity'));

    expect(mockActions.pop).not.toHaveBeenCalled();
    expect(navigationLock.isLocked()).toBe(false);
  });

  it('락이 잡혀 있거나 전환 중이면 무시한다', () => {
    let token = 0;
    act(() => {
      token = navigationLock.acquire();
    });
    act(() => navigation.popTo('HomeActivity'));
    expect(mockActions.pop).not.toHaveBeenCalled();
    act(() => navigationLock.release(token));

    mockStack = { ...mockStack, globalTransitionState: 'loading' };
    act(() => root.render(<Harness />));
    act(() => navigation.popTo('HomeActivity'));
    expect(mockActions.pop).not.toHaveBeenCalled();
  });

  it('같은 프레임의 popTo·pop 경합은 첫 action만 실행한다', () => {
    act(() => {
      navigation.popTo('HomeActivity');
      navigation.pop();
      navigation.popTo('ListActivity');
    });

    expect(mockActions.pop).toHaveBeenCalledTimes(1);
    expect(mockActions.pop).toHaveBeenCalledWith(3, undefined);
  });
});
