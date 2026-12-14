/** Planner codes as people say them: "org_16" is distributor 16, "factory" the factory. */
export function placeName(
  code: string,
  words: { factory: string; distributor: string; returns: string },
) {
  const returns = code.startsWith('returns ')
  const id = returns ? code.slice(8) : code
  const name =
    id === 'factory'
      ? words.factory
      : id.startsWith('org_')
        ? `${words.distributor} ${id.slice(4)}`
        : id
  return returns ? `${words.returns} ${name}` : name
}
