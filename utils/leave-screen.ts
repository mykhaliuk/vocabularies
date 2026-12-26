interface HistoryRouter {
  back: () => void;
  options: { history: { state: { back?: unknown } } };
}

type Navigate = (to: string, options: { replace: boolean }) => unknown;

export const leaveScreen = async (
  router: HistoryRouter,
  navigate: Navigate,
  fallback = '/feed',
): Promise<void> => {
  const previous = router.options.history.state.back;
  if (typeof previous === 'string') {
    router.back();
    return;
  }
  await navigate(fallback, { replace: true });
};
