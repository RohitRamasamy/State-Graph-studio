# Contributing to StateGraph Studio

Thank you for contributing to **StateGraph Studio**!

## Development Workflow

1. Fork and clone the repository:
   ```bash
   git clone https://github.com/RohitRamasamy/State-Graph-studio.git
   cd State-Graph-studio
   npm install
   ```
2. Start the dev server:
   ```bash
   npm run dev
   ```
3. Before opening a pull request, ensure all checks pass cleanly:
   ```bash
   npm run typecheck
   npm test
   npm run build
   ```

## Architectural Guidelines

- **Canonical Source of Truth**: All visual diagrams, validators, simulators, and exporters must read from and sync with `StateMachineModel` (`src/lib/schema/canonical.ts`).
- **Zero Arbitrary Code Execution**: Guard expressions must only be parsed and evaluated via the safe AST evaluator in `src/lib/guards/evaluator.ts` (never `eval()` or `new Function()`).
- **Layout Quality**: Changes to `src/lib/diagram/layout.ts` must pass all visual geometry checks (`nodeOverlapCount === 0`, `labelOverlapCount === 0`, `edgeNodeIntersectionCount === 0`) in `tests/layout.test.ts`.
- **Honest AI Telemetry**: Never mislabel `mock_dev` heuristic results as live LLM output, and keep all API keys strictly server-side.
