# @happydoran/stackflow-kit

React 애플리케이션에서 StackFlow 네비게이션을 안전하게 조립하기 위한 runtime-agnostic 패키지입니다. 같은 프레임의 중복 action을 막는 navigation lock, 타입이 지정된 `push`/`replace`, swipe-back, 화면 lifecycle과 runtime adapter 계약을 제공합니다.

![앱, 모바일 웹, 하단 탭 데모](./docs/demo.gif)

- **앱 (WebView)**: push 두 번 → swipe-back을 덜 밀면 원위치 → 충분히 밀면 pop → push 두 번 → `popTo('Tab1Activity')`로 세 화면을 한 번에 닫기
- **모바일 웹 · 같은 코드**: 왼쪽과 같은 조작을 동시에 합니다. `StackflowRuntimeProvider adapter={null}`이면 링크처럼 즉시 바뀌고 가장자리를 밀어도 화면이 따라오지 않습니다.
- **앱 · 하단 탭**: 탭은 `replaceTab`으로 전환 없이 바뀌고, 탭 위로 push한 화면은 탭바를 덮은 채 swipe-back·뒤로 버튼으로 돌아옵니다.

소스는 [`examples/demo`](./examples/demo)에 있습니다.

현재 `0.x` 단계이며 npm 최초 공개 배포 전입니다. 공개 API의 호환성 정책은 아래 “버전 정책”을 따릅니다.

## 설치

```bash
npm install @happydoran/stackflow-kit @stackflow/react @stackflow/react-ui-core react
```

지원 peer dependency 범위는 다음과 같습니다.

| 패키지                     | 지원 범위          |
| -------------------------- | ------------------ |
| `react`                    | `>=19.0.0 <20.0.0` |
| `@stackflow/react`         | `^1.12.0`          |
| `@stackflow/react-ui-core` | `^1.3.3`           |

화면 기본 스타일은 애플리케이션 진입점에서 한 번 가져옵니다.

```ts
import '@happydoran/stackflow-kit/styles.css';
```

### 전환 동작

push·pop은 임계 감쇠 스프링 곡선의 CSS transition으로 움직입니다. swipe-back은 드래그 중에는 손가락을 그대로 따라가고, 손을 떼면 버튼 pop과 같은 transition으로 끝까지 가거나 원위치로 돌아갑니다. 손을 뗀 뒤를 JS(rAF)로 그리지 않으므로 저전력 모드처럼 WebView가 rAF를 30fps로 낮춰도 마무리는 컴포지터에서 매끄럽게 움직입니다.

- push·pop 곡선은 `styles.css`의 CSS `linear()` 값(`--stackflow-kit-easing`)입니다. `linear()`를 지원하지 않는 브라우저(iOS 17.2 미만 등)나 `styles.css`를 가져오지 않은 경우에는 같은 스프링에 맞춘 `cubic-bezier` 근사를 씁니다.
- 아래 화면은 너비의 `PARALLAX_OFFSET_RATIO`(30%)만큼 밀리고, 위 화면의 dim이 10% 어둡게 덮습니다. 아래 화면 위치는 `StackScreen`이 위 화면의 전이와 같은 커밋에서 바꿉니다.
- 전환 시간은 `STACK_TRANSITION_DURATION_MS`이고, `stackflow()`의 `transitionDuration`에도 같은 값을 넘깁니다.

## Activity 타입과 안전한 네비게이션

소비 애플리케이션이 기존 StackFlow `stackflow()` 설정을 소유하고, module augmentation으로 Activity별 params를 등록합니다. 화면 전환 방식은 아래 “Runtime과 화면 전환”의 `StackflowRuntimeProvider`가 정합니다.

```tsx
'use client';

import { stackflow } from '@stackflow/react';
import { STACK_TRANSITION_DURATION_MS, useStackNavigation } from '@happydoran/stackflow-kit';

declare module '@happydoran/stackflow-kit' {
  interface StackActivityRegistry {
    HomeActivity: Record<string, never>;
    DetailActivity: { itemId: string };
  }
}

const activities = {
  HomeActivity,
  DetailActivity,
};

export const { Stack } = stackflow({
  activities,
  transitionDuration: STACK_TRANSITION_DURATION_MS,
});

function OpenDetailButton() {
  const navigation = useStackNavigation();

  return (
    <button
      disabled={navigation.isTransitioning}
      onClick={() => navigation.push('DetailActivity', { itemId: 'item-1' })}
    >
      상세 보기
    </button>
  );
}
```

`push`, `replace`, `replaceTab`, `pop`, `popTo`는 공통 lock을 경유합니다. 화면 코드에서 `@stackflow/react`의 `useActions()`를 직접 호출하면 이 보호를 우회하므로, 사용자 action에는 `useStackNavigation()`을 사용합니다.

`popTo(activityName, params?, options?)`는 스택 아래의 `activityName`까지 한 번의 pop으로 닫고, 맨 위 화면만 pop 전환을 그립니다. 같은 이름이 여러 번 있으면 가장 위의 것까지 닫습니다. 스택에 없으면(딥링크·새로고침으로 루트가 된 화면) `replaceTab(activityName, params)`으로 대체합니다. params는 이 대체 경로에만 쓰입니다. 대상이 이미 맨 위이거나 전환·lock 중이면 무시합니다.

## StackScreen 조립

`StackScreen`은 AppBar나 디자인 시스템을 포함하지 않습니다. `renderHeader`, `renderContent`, `classNames`로 애플리케이션 UI를 주입합니다.

```tsx
import { StackScreen } from '@happydoran/stackflow-kit';

export function DetailActivity() {
  return (
    <StackScreen
      renderHeader={({ isRoot, isTransitioning, pop }) => (
        <header>
          {!isRoot && (
            <button disabled={isTransitioning} onClick={pop}>
              뒤로
            </button>
          )}
        </header>
      )}
      renderContent={(children) => <main>{children}</main>}
    >
      상세 콘텐츠
    </StackScreen>
  );
}
```

## Runtime과 화면 전환

같은 서비스가 앱(WebView)과 일반 브라우저(데스크톱·모바일 Safari·Chrome·인앱 브라우저)에서 모두 열릴 때, 화면 전환 규칙은 이 패키지가 정합니다. 소비자는 “host runtime 안인가”만 판별해 `StackflowRuntimeProvider`에 넘깁니다. 패키지는 `window.ReactNativeWebView` 같은 runtime을 직접 판별하지 않습니다.

| `adapter`                   | 동작                                                                                                                                  |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| host runtime adapter (앱)   | StackFlow 전환: 슬라이드·dim·swipe-back, host back event와 stack 상태 연동                                                             |
| `null` (일반 브라우저)      | 링크처럼 즉시 전환: 전환·dim·swipe-back 없음, `push`·`replace`·`pop`·`popTo`를 `animate: false`로 보내고 브라우저 뒤로·앞으로도 즉시 반영 |
| Provider 없음               | 0.3.1까지와 같은 StackFlow 전환. `StackScreen`의 `runtimeAdapter` prop만 runtime 연동에 쓴다                                           |

일반 브라우저의 뒤로 버튼과 모바일 가장자리 스와이프는 막을 수 없고 브라우저가 자체 전환을 그립니다. 앱식 슬라이드·swipe-back을 겹치면 두 번 움직이거나 제스처가 충돌하므로 끕니다.

```tsx
'use client';

import { StackflowRuntimeProvider, type StackflowRuntimeAdapter } from '@happydoran/stackflow-kit';

const hostRuntimeAdapter: StackflowRuntimeAdapter = {
  publishStackState: ({ canGoBack }) => hostBridge.send({ canGoBack }),
  subscribeBackPress: (handler) => hostBridge.subscribe('back', handler),
};

export function StackRoot() {
  // 서버 렌더와 hydration 첫 렌더가 같도록 판별 값은 useSyncExternalStore 등으로 서버에서 false를 돌려준다.
  const isHostRuntime = useIsHostRuntime();
  return (
    <StackflowRuntimeProvider adapter={isHostRuntime ? hostRuntimeAdapter : null}>
      <Stack />
    </StackflowRuntimeProvider>
  );
}
```

- Provider는 `stackflow()`가 만든 `<Stack>`을 감쌉니다. activity 컴포넌트 최상단의 `useStackNavigation()`까지 닿아야 하기 때문입니다.
- `StackScreen`의 `runtimeAdapter` prop은 Provider adapter를 덮습니다(예: 특정 화면에서 `publishStackState`를 바꿀 때). 전환 방식은 Provider만 정합니다.
- `subscribeBackPress`는 구독 해제 함수를 반환해야 합니다.
- 한계: 브라우저 뒤로·앞으로는 `historySyncPlugin`이 옵션 없이 pop·push하므로, 화면은 즉시 바뀌지만 `transitionDuration` 동안 StackFlow 전환 상태가 idle이 아니어서 그 사이 누른 이동은 무시됩니다. `preventSwipeBack`과 host back guard도 브라우저 뒤로에는 적용되지 않습니다.

## 저수준 navigation lock

React hook 밖에서 동일 lock을 연동해야 할 때만 별도 export를 사용합니다.

```ts
import { navigationLock } from '@happydoran/stackflow-kit/navigation-lock';

const token = navigationLock.acquire();
try {
  // navigation과 경합하면 안 되는 동기 작업
} finally {
  navigationLock.release(token);
}
```

## 버전 정책

- SemVer를 사용합니다.
- `0.x` 동안 호환되지 않는 공개 API 변경은 minor 버전을 올리고, 호환되는 수정은 patch 버전을 올립니다.
- 각 릴리스 변경 내역은 `stackflow-kit-vX.Y.Z` GitHub Release가 소유합니다. 별도 `CHANGELOG.md`를 중복 유지하지 않습니다.
- 안정화 이후 `1.0.0`에서 공개 API 호환성 보장을 시작합니다.

## 개발 검증

navigation lock, guarded action, `popTo`, runtime별 전환 방식, swipe, screen lifecycle의 동작은 `tests/`가 소유합니다.

```bash
npm run typecheck
npm test                 # 동작 테스트 (jsdom)
npm run verify:package   # tarball을 Next.js와 Vite fixture에 설치해 배포 산출물 검증
```

README의 데모 GIF는 `examples/demo`에서 다시 녹화합니다. 로컬 Chrome과 ffmpeg가 필요합니다.

```bash
cd examples/demo && npm install
npm run dev              # 다른 터미널에서
npm run record           # docs/demo.gif 갱신
```

MIT License로 배포합니다. 공개 source repository와 npm scope 권한이 준비되기 전에는 패키지를 배포하지 않습니다.
