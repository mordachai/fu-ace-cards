let adapter;

export function supportsAutomation() {
  return game.system.id === 'projectfu' && game.system.version === '5.0.1';
}

function loadAdapter() {
  // ProjectFU 5.0.1 does not expose these pipelines as a public module API.
  if (!supportsAutomation()) {
    throw new Error('Automatic effects are available on ProjectFU 5.0.1. Resolve this effect manually.');
  }
  adapter ??= Promise.all([
    import('/systems/projectfu/module/helpers/inline-helper.mjs'),
    import('/systems/projectfu/module/checks/damage-data.mjs'),
    import('/systems/projectfu/module/pipelines/damage-pipeline.mjs'),
    import('/systems/projectfu/module/pipelines/resource-pipeline.mjs'),
    import('/systems/projectfu/module/pipelines/effects.mjs')
  ]).then(parts => Object.assign({}, ...parts));
  return adapter;
}

export async function applyEffect(source, target, operation) {
  const { effect, element, statuses } = operation;
  const api = await loadAdapter();
  const origin = api.InlineSourceInfo.fromInstance(source, null, operation.label);
  if (effect.kind === 'damage') {
    const data = api.DamageData.construct(element, effect.amount);
    const ignore = effect.ignoreResistance === true;
    const request = new api.DamageRequest(origin, [target], data, { ignoreResistance: ignore, ignoreImmunities: ignore });
    await api.DamagePipeline.process(request);
  }
  if (effect.kind === 'recover') {
    for (const resource of effect.resources) {
      await api.ResourcePipeline.processRecovery(new api.ResourceRequest(origin, [target], resource, effect.amount));
    }
  }
  if (effect.kind === 'status') {
    for (const id of statuses) {
      if (effect.remove) await api.disableStatusEffect(target, id);
      else if (!target.statuses.has(id)) await api.createStatusEffect(target, id, origin);
    }
  }
}
