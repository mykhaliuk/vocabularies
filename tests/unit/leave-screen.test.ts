import { describe, expect, mock, test } from 'bun:test';
import { leaveScreen } from '../../utils/leave-screen';

const routerBehind = (back: unknown) => ({
  back: mock(() => {}),
  options: { history: { state: { back } } },
});

describe('leaveScreen', () => {
  test('goes back when our own route is behind this one', async () => {
    const router = routerBehind('/feed');
    const navigate = mock(() => Promise.resolve());

    await leaveScreen(router, navigate);

    expect(router.back).toHaveBeenCalledTimes(1);
    expect(navigate).not.toHaveBeenCalled();
  });

  test('replaces to the feed when nothing is behind', async () => {
    const router = routerBehind(null);
    const navigate = mock(() => Promise.resolve());

    await leaveScreen(router, navigate);

    expect(router.back).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith('/feed', { replace: true });
  });

  test('replaces to the given screen when nothing is behind', async () => {
    const navigate = mock(() => Promise.resolve());

    await leaveScreen(routerBehind(null), navigate, '/profile');

    expect(navigate).toHaveBeenCalledWith('/profile', { replace: true });
  });

  test('a rejected navigation reaches the caller', async () => {
    const router = routerBehind(null);
    const failure = new Error('chunk failed');
    const navigate = mock(() => Promise.reject(failure));

    await expect(leaveScreen(router, navigate)).rejects.toBe(failure);
  });
});
