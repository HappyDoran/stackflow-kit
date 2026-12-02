import { basicRendererPlugin } from '@stackflow/plugin-renderer-basic';
import { stackflow, useActivity, useActivityParams } from '@stackflow/react';
import {
  STACK_TRANSITION_DURATION_MS,
  StackScreen,
  StackflowRuntimeProvider,
  useStackNavigation,
} from '@happydoran/stackflow-kit';
import '@happydoran/stackflow-kit/styles.css';
import { useEffect, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';

declare module '@happydoran/stackflow-kit' {
  interface StackActivityRegistry {
    Tab1Activity: Record<string, never>;
    Tab2Activity: Record<string, never>;
    Tab3Activity: Record<string, never>;
    DetailActivity: { menu: string };
  }
}

type TabName = 'Tab1Activity' | 'Tab2Activity' | 'Tab3Activity';

// iOS 시스템 색
const colors = ['#ff3b30', '#ff9500', '#ffcc00', '#34c759', '#00c7be', '#007aff', '#5856d6', '#af52de'];
const color = (menu: number) => colors[(menu - 1) % colors.length];
const MENU_COUNT = 8;

const tabIcons: Record<TabName, ReactNode> = {
  Tab1Activity: <rect x="4" y="4" width="18" height="18" rx="4" />,
  Tab2Activity: <circle cx="13" cy="13" r="9" />,
  Tab3Activity: <path d="M13 4 22 21H4Z" />,
};

const tabs: TabName[] = ['Tab1Activity', 'Tab2Activity', 'Tab3Activity'];

function BackChevron() {
  return (
    <svg width="13" height="21" viewBox="0 0 13 21" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      <path d="M11 2 2.5 10.5 11 19" />
    </svg>
  );
}

function Screen({ title, path, tab, children }: { title: string; path: string; tab?: TabName; children: ReactNode }) {
  const navigation = useStackNavigation();
  const { isActive } = useActivity();
  // 모바일 웹(Safari) 주소창: 맨 위 화면의 경로를 보여준다
  useEffect(() => {
    if (isActive) document.getElementById('url')!.textContent = `example.com${path}`;
  }, [isActive, path]);

  return (
    <StackScreen
      backgroundColor="#f2f2f7"
      renderHeader={({ isRoot, isTransitioning, pop }) => (
        <header>
          {!isRoot && (
            <button aria-label="뒤로" disabled={isTransitioning} onClick={pop}>
              <BackChevron />
            </button>
          )}
          {title}
        </header>
      )}
      renderContent={(content) => (
        <div className="body">
          <main>{content}</main>
          {tab && (
            <nav className="tabbar">
              {tabs.map((name, i) => (
                <button
                  key={name}
                  className={name === tab ? 'active' : undefined}
                  onClick={() => name !== tab && navigation.replaceTab(name)}
                >
                  <svg width="26" height="26" viewBox="0 0 26 26" fill="currentColor">
                    {tabIcons[name]}
                  </svg>
                  <span>탭 {i + 1}</span>
                </button>
              ))}
            </nav>
          )}
        </div>
      )}
    >
      {children}
    </StackScreen>
  );
}

function MenuGroup({ menus, title }: { menus: number[]; title?: string }) {
  const navigation = useStackNavigation();
  return (
    <>
      {title && <div className="section-title">{title}</div>}
      <div className="group">
        {menus.map((menu) => (
          <button key={menu} className="row" onClick={() => navigation.push('DetailActivity', { menu: String(menu) })}>
            <span className="icon" style={{ background: color(menu) }} />
            <span className="label">메뉴 {menu}</span>
          </button>
        ))}
      </div>
    </>
  );
}

function Tab1Activity() {
  return (
    <Screen title="탭 1" path="/" tab="Tab1Activity">
      <MenuGroup title="섹션 1" menus={[1, 2, 3, 4]} />
      <MenuGroup title="섹션 2" menus={[5, 6, 7]} />
    </Screen>
  );
}

function Tab2Activity() {
  const navigation = useStackNavigation();
  return (
    <Screen title="탭 2" path="/tab2" tab="Tab2Activity">
      <div className="section-title">섹션 1</div>
      <div className="grid">
        {[1, 2, 3, 4, 5, 6].map((menu) => (
          <button key={menu} style={{ background: color(menu) }} onClick={() => navigation.push('DetailActivity', { menu: String(menu) })}>
            메뉴 {menu}
          </button>
        ))}
      </div>
    </Screen>
  );
}

function Tab3Activity() {
  return (
    <Screen title="탭 3" path="/tab3" tab="Tab3Activity">
      <div className="section-title" />
      <div className="avatar">
        사용자
        <small>설명 텍스트</small>
      </div>
      <MenuGroup title="섹션 1" menus={[5, 6, 7]} />
    </Screen>
  );
}

function DetailActivity() {
  const navigation = useStackNavigation();
  const menu = Number(useActivityParams<{ menu: string }>().menu);
  const next = (menu % MENU_COUNT) + 1;
  return (
    <Screen title={`메뉴 ${menu}`} path={`/menu/${menu}`}>
      <div className="hero" style={{ background: color(menu) }} />
      <MenuGroup title="하위 메뉴" menus={[next, (next % MENU_COUNT) + 1]} />
      <button className="cta" onClick={() => navigation.popTo('Tab1Activity')}>
        처음으로 (popTo)
      </button>
    </Screen>
  );
}

const { Stack } = stackflow({
  activities: { Tab1Activity, Tab2Activity, Tab3Activity, DetailActivity },
  initialActivity: () => 'Tab1Activity',
  plugins: [basicRendererPlugin()],
  transitionDuration: STACK_TRANSITION_DURATION_MS,
});

// ?runtime=web: 일반 브라우저처럼 adapter를 null로 넘겨 전환·swipe-back 없이 즉시 바꾼다
const query = new URLSearchParams(location.search);
const isWeb = query.get('runtime') === 'web';
document.body.classList.add(isWeb ? 'web' : 'app');
document.getElementById('caption')!.textContent = query.get('caption') ?? (isWeb ? '모바일 웹' : '앱 (WebView)');

createRoot(document.getElementById('root')!).render(
  isWeb ? (
    <StackflowRuntimeProvider adapter={null}>
      <Stack />
    </StackflowRuntimeProvider>
  ) : (
    <Stack />
  )
);
