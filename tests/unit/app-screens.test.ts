import { Glob } from 'bun';
import { expect, test } from 'bun:test';
import { APP_SCREENS } from '../../shared/app-screens';

test('the list holds exactly the pages behind sign-in', async () => {
  const guarded: string[] = [];
  for await (const path of new Glob('pages/**/*.vue').scan('.')) {
    const source = await Bun.file(path).text();
    if (!/definePageMeta\(\{[^}]*middleware: 'auth'/.test(source)) continue;
    guarded.push(
      path
        .replace(/^pages/, '')
        .replace(/\.vue$/, '')
        .replace(/\[\w+\]/, '*'),
    );
  }

  expect(guarded.toSorted()).toEqual([...APP_SCREENS].toSorted());
});
