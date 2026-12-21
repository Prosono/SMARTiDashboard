import { useEffect, useRef, useState } from "react";

type Config = Record<string, any>;
const steps = ({ triggers, conditions, actions }: Config) => ({
  triggers,
  conditions,
  actions,
});
type Steps = ReturnType<typeof steps>;

// Step edits are immutable. Retain the original objects (including draft picker
// context), never copy the whole home or overwrite automation metadata on undo.
export function useFlowHistory(
  config: Config,
  patch: (v: Config) => void,
  editing: boolean,
) {
  const before = useRef<Steps | null>(null);
  const [past, setPast] = useState<Steps[]>([]);
  const [future, setFuture] = useState<Steps[]>([]);
  const [revision, setRevision] = useState(0);

  function change(value: Config) {
    before.current ??= steps(config);
    patch(value);
  }

  // One undo operation per inspector visit, including edits in nested branches.
  useEffect(() => {
    const original = before.current;
    if (!original || editing) return;
    before.current = null;
    if (JSON.stringify(original) === JSON.stringify(steps(config))) return;
    setPast((items) => [...items.slice(-49), original]);
    setFuture([]);
  }, [config, editing]);

  function restore(redo: boolean) {
    const snapshot = (redo ? future : past).at(-1);
    if (editing || !snapshot) return;
    const current = steps(config);
    (redo ? setFuture : setPast)((items) => items.slice(0, -1));
    (redo ? setPast : setFuture)((items) => [...items, current]);
    setRevision((value) => value + 1);
    patch(snapshot);
  }
  return {
    change,
    restore,
    revision,
    canUndo: !!past.length,
    canRedo: !!future.length,
  };
}
