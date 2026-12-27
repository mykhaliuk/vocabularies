import { clickUntil, expect, openCompose, test } from './fixtures';
import {
  RECORD,
  hidePage,
  microphoneStates,
  recordVoice,
  refuseMicrophone,
  speakFor,
  stopAtOnce,
  watchMicrophone,
} from './microphone';
import {
  FROM_DEVICE,
  expectPlaying,
  grantPremium,
  watchPlayers,
} from './moments';
import { accountOf, write } from './waiting';
import type { Page } from '@playwright/test';

const button = (page: Page, name: string) =>
  page.locator('.compose').getByRole('button', { name, exact: true });
const keepButton = (page: Page) => button(page, 'Keep');
const recorded = (page: Page) => page.locator('.recorded');
const shownTime = (page: Page) => recorded(page).locator('.audio__time');
const problem = (page: Page) => page.locator('.attach__fail');
const question = (page: Page) => page.locator('.discard--open');

const startOver = async (page: Page) => {
  await watchPlayers(page);
  await page.reload();
  await write(page, 'bapple');
  await watchMicrophone(page);
};

const openWordWithClip = async (page: Page) => {
  const created = await page.request.post('/api/entries', {
    data: {
      word: 'bapple',
      media: { contentType: 'audio/mp4', sizeBytes: 40_000 },
    },
  });
  const { entry } = (await created.json()) as { entry: { id: string } };
  await page.goto(`/entries/${entry.id}`);
  await clickUntil(page.getByRole('button', { name: /more actions/i }), () =>
    expect(page.locator('.actions__menu')).toBeVisible({ timeout: 1000 }),
  );
  await page.getByRole('menuitem', { name: /edit word/i }).click();
};

test.describe('recording a voice in the form', () => {
  test('a recording plays, is made again and is removed', async ({
    authedPage: page,
  }) => {
    await startOver(page);
    await recordVoice(page);
    expect(await microphoneStates(page)).toEqual(['ended']);
    await expect(button(page, 'play')).toBeFocused();

    await button(page, 'play').click();
    await expectPlaying(page, FROM_DEVICE);

    await expect(shownTime(page)).toHaveText(/^0:0[1-3]$/);
    await recordVoice(page, 'record again', 4);
    await expect(shownTime(page)).toHaveText(/^0:0[4-9]$/);

    await button(page, 'remove').click();
    await expect(button(page, 'remove')).toHaveCount(0);
    await expect(page.getByRole('button', { name: RECORD })).toBeVisible();
  });

  test('the word cannot be kept before the recording is stopped', async ({
    authedPage: page,
  }) => {
    await startOver(page);
    await page.getByRole('button', { name: RECORD }).click();
    await speakFor(page, 1);
    await expect(keepButton(page)).toBeDisabled();

    await button(page, 'Stop').click();
    await expect(keepButton(page)).toBeEnabled();
  });

  test('a hidden page ends the recording and keeps the first part', async ({
    authedPage: page,
  }) => {
    await startOver(page);
    await page.getByRole('button', { name: RECORD }).click();
    await speakFor(page, 1);
    await hidePage(page);

    await expect(recorded(page)).toContainText('the recording stopped early');
  });

  test('the last seconds before the limit of the plan count down', async ({
    authedPage: page,
  }) => {
    await page.clock.install();
    await startOver(page);
    await page.getByRole('button', { name: RECORD }).click();
    await speakFor(page, 1);
    await page.clock.fastForward(171_000);
    await expect(page.locator('.voice__time')).toHaveText(/^\s*[5-9] s left/);
  });

  test('a recording that is stopped at once says that nothing is there', async ({
    authedPage: page,
  }) => {
    await startOver(page);
    await stopAtOnce(page);
    await page.getByRole('button', { name: RECORD }).click();

    await expect(problem(page)).toContainText('nothing was recorded');
  });
});

test('a recording that cannot play says so', async ({ authedPage: page }) => {
  await startOver(page);
  await recordVoice(page);
  await page.evaluate(() => {
    HTMLMediaElement.prototype.play = async () => {
      throw new DOMException('broken', 'NotSupportedError');
    };
  });
  await button(page, 'play').click();

  await expect(recorded(page).getByRole('alert')).toBeVisible();
});

test.describe('a question that is not answered', () => {
  test('can be given up without losing the word', async ({
    authedPage: page,
  }) => {
    await startOver(page);
    await page.evaluate(() => {
      navigator.mediaDevices.getUserMedia = () => new Promise(() => {});
    });
    await page.getByRole('button', { name: RECORD }).click();
    await expect(keepButton(page)).toBeDisabled();
    await page.locator('.voice__give-up').click();

    await expect(page.getByRole('button', { name: RECORD })).toBeVisible();
    await expect(keepButton(page)).toBeEnabled();
  });
});

test.describe('a microphone that is refused', () => {
  test('the word can be kept without it, or the person tries again', async ({
    authedPage: page,
  }) => {
    await startOver(page);
    await refuseMicrophone(page);
    await page.getByRole('button', { name: RECORD }).click();

    await expect(problem(page)).toContainText("can't use the microphone");
    await expect(button(page, 'upload a clip')).toBeVisible();
    await expect(keepButton(page)).toBeEnabled();

    await recordVoice(page, 'try again');
    await expect(problem(page)).toHaveCount(0);
  });

  test('a second try that is refused leaves the first recording', async ({
    authedPage: page,
  }) => {
    await startOver(page);
    await recordVoice(page);
    await refuseMicrophone(page);
    await button(page, 'record again').click();

    await expect(problem(page)).toContainText("can't use the microphone");
    await button(page, 'play').click();
    await expectPlaying(page, FROM_DEVICE);
  });
});

test.describe('leaving the form', () => {
  test('a running recording is asked about, and goes with the form', async ({
    authedPage: page,
  }) => {
    await openCompose(page);
    await watchMicrophone(page);
    await page.getByRole('button', { name: RECORD }).click();
    await speakFor(page, 1);
    await button(page, 'Cancel').click();
    await page.getByRole('button', { name: /keep editing/i }).click();
    await expect(question(page)).toHaveCount(0);
    expect(await microphoneStates(page)).toEqual(['live']);

    await button(page, 'Cancel').click();
    await page.getByRole('button', { name: /^discard$/i }).click();
    await expect(page.locator('.compose--open')).toHaveCount(0);
    expect(await microphoneStates(page)).toEqual(['ended']);

    await openCompose(page);
    await expect(page.getByRole('button', { name: RECORD })).toBeVisible();
    await expect(recorded(page)).toHaveCount(0);
  });

  test('a sound that plays ends with the form', async ({
    authedPage: page,
  }) => {
    await startOver(page);
    await recordVoice(page);
    await page.evaluate(() => {
      const { play } = HTMLMediaElement.prototype;
      HTMLMediaElement.prototype.play = function playForEver() {
        this.loop = true;
        return play.call(this);
      };
    });
    await button(page, 'play').click();
    await expectPlaying(page, FROM_DEVICE);

    await button(page, 'Cancel').click();
    await page.getByRole('button', { name: /^discard$/i }).click();

    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (
              window as unknown as { players: { element: HTMLMediaElement }[] }
            ).players.at(-1)?.element.paused,
        ),
      )
      .toBe(true);
  });
});

test('nothing can be recorded while the changes of a word are saved', async ({
  authedPage: page,
}) => {
  await openWordWithClip(page);
  await button(page, 'replace').click();
  await page.locator('#compose-word').fill('bapple-corrected');
  let finish = () => {};
  const isHeld = new Promise<void>((resolve) => {
    finish = resolve;
  });
  await page.route('**/api/entries/**', async (route) => {
    if (route.request().method() === 'PATCH') await isHeld;
    await route.continue();
  });
  await button(page, 'Save changes').click();

  await expect(page.getByRole('button', { name: RECORD })).toBeDisabled();
  finish();
  await expect(page.locator('.compose--open')).toHaveCount(0);
});

test.describe('the other ways to add a clip', () => {
  test('the line names a video only for a plan that has videos', async ({
    authedPage: page,
  }) => {
    await openCompose(page);
    await expect(button(page, 'or upload a voice clip')).toBeVisible();
    await expect(page.locator('.attach__note')).toBeVisible();

    await grantPremium(await accountOf(page));
    await page.reload();
    await openCompose(page);
    await expect(
      button(page, 'or upload a voice clip or a video'),
    ).toBeVisible();
    await expect(page.locator('.attach__note')).toHaveCount(0);
  });

  test('a browser that cannot record offers the upload only', async ({
    authedPage: page,
  }) => {
    await page.addInitScript(() => {
      Reflect.deleteProperty(window, 'MediaRecorder');
    });
    await page.reload();
    await openCompose(page);

    await expect(page.locator('.attach__zone')).toContainText(
      'upload a voice clip',
    );
    await expect(page.getByRole('button', { name: RECORD })).toHaveCount(0);
  });

  test('replacing the clip of a word can be given up', async ({
    authedPage: page,
  }) => {
    await openWordWithClip(page);
    await button(page, 'replace').click();
    await expect(page.getByRole('button', { name: RECORD })).toBeVisible();

    await button(page, 'keep the one I have').click();

    await expect(page.locator('.attach__kept-label')).toHaveText('voice kept');
  });
});
