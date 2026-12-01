'use client';

import { StackScreen, StackflowRuntimeProvider, type StackNavigation } from '@happydoran/stackflow-kit';

declare module '@happydoran/stackflow-kit' {
  interface StackActivityRegistry {
    FixtureActivity: { id: string };
  }
}

function verifyNavigationTypes(navigation: StackNavigation) {
  navigation.push('FixtureActivity', { id: 'fixture' });
  // @ts-expect-error FixtureActivity에는 id가 필요하다.
  navigation.push('FixtureActivity', {});
  navigation.popTo('FixtureActivity', { id: 'fixture' }, { animate: false });
  // @ts-expect-error 스택에 없을 때 replaceTab으로 대체하므로 params가 필요하다.
  navigation.popTo('FixtureActivity');
}

void verifyNavigationTypes;

export function ClientProbe() {
  return (
    <StackflowRuntimeProvider adapter={null}>
      <p>{StackScreen.name}</p>
    </StackflowRuntimeProvider>
  );
}
