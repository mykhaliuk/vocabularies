export const mergePeople = <Shown extends { id: string }>(
  shown: Shown[],
  present: Shown[],
  keptId?: string,
): Shown[] => {
  const byId = new Map(present.map((person) => [person.id, person]));
  const shownIds = new Set(shown.map(({ id }) => id));
  const stillShown = shown
    .map((person) => byId.get(person.id) ?? person)
    .filter(({ id }) => byId.has(id) || id === keptId);
  return [...stillShown, ...present.filter(({ id }) => !shownIds.has(id))];
};
