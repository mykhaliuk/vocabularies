import { expect } from './fixtures';
import type { Page } from '@playwright/test';

export const RECORD = 'record their voice';

interface Watched {
  tracks: MediaStreamTrack[];
}

export const watchMicrophone = (page: Page) =>
  page.evaluate(() => {
    const tracks: MediaStreamTrack[] = [];
    Object.assign(window, { tracks });
    const { mediaDevices } = navigator;
    const ask = mediaDevices.getUserMedia.bind(mediaDevices);
    mediaDevices.getUserMedia = async (wanted) => {
      const stream = await ask(wanted);
      tracks.push(...stream.getTracks());
      return stream;
    };
  });

export const microphoneStates = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as Watched).tracks.map(({ readyState }) => readyState),
  );

export const refuseMicrophone = (page: Page) =>
  page.evaluate(() => {
    const { mediaDevices } = navigator;
    const ask = mediaDevices.getUserMedia;
    mediaDevices.getUserMedia = async () => {
      mediaDevices.getUserMedia = ask;
      throw new DOMException('refused', 'NotAllowedError');
    };
  });

export const hidePage = (page: Page) =>
  page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', {
      value: 'hidden',
      configurable: true,
    });
    document.dispatchEvent(new Event('visibilitychange'));
    Reflect.deleteProperty(document, 'visibilityState');
  });

export const stopAtOnce = (page: Page) =>
  page.evaluate(() => {
    const observer = new MutationObserver(() => {
      const stop = document.querySelector<HTMLElement>('.voice .v-btn');
      if (stop === null) return;
      observer.disconnect();
      stop.click();
    });
    observer.observe(document.body, { childList: true, subtree: true });
  });

const stopButton = (page: Page) =>
  page.getByRole('button', { name: 'Stop', exact: true });

export const speakFor = async (page: Page, seconds: number) => {
  await expect(stopButton(page)).toBeVisible();
  await expect
    .poll(async () => {
      const shown = await page.locator('.voice__time').textContent();
      return Number(shown?.match(/^\s*0:(\d\d)/)?.[1]);
    })
    .toBeGreaterThanOrEqual(seconds);
};

export const recordVoice = async (
  page: Page,
  control = RECORD,
  seconds = 1,
) => {
  await page.getByRole('button', { name: control }).click();
  await speakFor(page, seconds);
  await stopButton(page).click();
  await expect(page.locator('.recorded')).toBeVisible();
};
