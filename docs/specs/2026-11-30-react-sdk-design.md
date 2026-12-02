# React SDK 设计（@sunbay/checkout-sdk-react）

状态：待审批。日期：2026-11-30。

## 1. 意图与原因

JS SDK（`@sunbay/checkout-sdk-js`，当前 0.4.0）已基本稳定。React 商户目前要自己处理 `createCheckout` 的异步创建、Element 的挂载与销毁、互斥规则、Strict Mode 双重执行和 options 变化。这些样板代码容易出错，也是接入成本的主要来源。

我们提供官方 React 封装，目标是：

- API 对齐 Stripe（`@stripe/react-stripe-js`）。本 SDK 本身大量参考 Stripe，Stripe 迁移过来的开发者心智负担和学习成本最低。
- API 清晰简洁，符合主流 React 习惯（Provider + 组件 + hooks，受控/非受控遵循常规）。
- 测试完整，覆盖所有用例场景，并按 React 版本矩阵验证。
- 把“JS SDK 任何变更都要同步评估 React 版”固化进 AGENTS 规则。

## 2. 目标、非目标、反目标

目标
- 新包 `@sunbay/checkout-sdk-react`，位于 `sdk/web/react/`，加入 pnpm workspace。
- 覆盖 JS SDK 当前全部公开能力（见 §5 能力映射表），不遗漏。
- 兼容 React `>=16.9.0 <20.0.0`。
- 完整的类型定义，ESM + CJS 双产物，tree-shakable。
- 完整测试（见 §8）。
- 文档：`react/README.md`、`react/docs/api.md`、迁移/接入指南。

非目标
- 不实现 React Native（另有规划）。
- 不引入 UI 样式组件库，不渲染业务 UI（`PayButton` 等不提供，支付按钮由商户自己写，见 §4.3）。
- 不改 protocol 的行为和 `PROTOCOL_MAJOR`。仅在 `ErrorCode` 里新增 `CANCELLED`（向后兼容，见 §3a）。js 只做 §3a 列出的前置改动（取消能力），其余 js 行为不动。若实现中发现 js 还缺别的能力，先记录，作为独立变更走 §10 的流程。
- 不做 SSR 数据获取。只保证服务端渲染安全（不在服务端访问 `window` 或创建 iframe）。

反目标（出现即视为失败，即使功能可用）
- 卡数据以任何形式经过 React 层、props、state、context 或事件（PCI 约束，与 js 一致）。
- 在 Strict Mode 下重复创建 checkout、重复挂载 iframe，或销毁后仍有监听残留。
- 因 React 包的存在而要求商户同时升级 js 以外的东西，或使 js 包依赖 React。

## 3. 约束

- 语言：`sdk/web` 规则要求代码、注释、JSDoc、测试描述、代码内字符串全部英文。Markdown 文档不受限。
- 包管理：pnpm，从仓库根执行。
- `js` 作为 **peerDependency**（Stripe 方式），同时作为 devDependency 用 `workspace:*` 在本仓开发。`react`、`react-dom` 为 peerDependency，范围 `>=16.9 <20`（异步 `act` 自 16.9 起才有，测试套件无法在 16.8 上运行；库代码本身只用 16.8 的 API，但未经测试的版本不声明支持）。
- 版本策略：沿用 lockstep。react 与 protocol、js 三个包始终同版本号，一起发布。发布后的 peer 范围写成 `@sunbay/checkout-sdk-js: ^<version>`（0.x 阶段按 `~` 还是 `^` 由实现时按 semver 对 0.x 的语义确认，见 §11）。
- 不使用高版本 React API：`useId`、`useSyncExternalStore`、`use`、`useEffectEvent`、`useTransition` 一律不用。订阅用 `useState` + `useEffect` + `useRef`。
- 不依赖 `prop-types`。类型由 TypeScript 保证。
- 服务端渲染安全：模块顶层和 render 阶段不访问 `window` / `document`，所有副作用在 `useEffect` 内。
- 包体：react 包不 bundle js、protocol、react。

## 3a. 前置任务：js 层取消能力（先于 React 实现，独立提交）

评审发现 js 层本身有两处缺口，Strict Mode 会把它们放大成必现问题，任何 SPA 路由切换也会遇到。决定在 js 层修复，React 层只使用它们。

1. `createCheckout` 支持 `signal?: AbortSignal`。
   - `signal` 触发（含调用时已经 aborted）时，立即销毁 transport 和 hidden iframe，不等握手或 `initialize` 结束，并以取消错误 reject。
   - 握手超时、初始化成功之后触发的 abort 不影响已返回的实例（实例用 `destroy()` 销毁）。
   - 已 aborted 的 signal 不创建 iframe。
2. 新增稳定的取消错误码 `ErrorCode.CANCELLED`（`ErrorCode` 定义在 `protocol/src/errors.ts`，所以这是 protocol 的向后兼容新增，不升 `PROTOCOL_MAJOR`），统一两条取消路径：
   - `createCheckout` 被 signal 取消。
   - `CheckoutElement.mount()` 因 `unmount()` 取消。该路径目前抛 `RUNTIME_LOAD_FAILED`（“Mount cancelled”），与真实加载失败无法区分，改用新错误码。
   - `destroy()` 取消 mount 仍抛 `INSTANCE_DESTROYED`，保持不变（向后兼容）。
3. 属于向后兼容的新增，minor 版本。改动范围：`js/src`、`js/test`（含 abort 时序、已 aborted、握手中/initialize 中取消、取消后无残留 iframe 与监听、`unmount` 取消码）、`js/docs/api/api.md`、`js/README.md`、`js/CHANGELOG.md`、`ErrorCode` 导出。
4. 注意 `unmount()` 取消码改变是对旧行为的收紧：在 CHANGELOG 里单独标注，并检查 `test-e2e/` 和 `showcase/` 是否依赖该错误码。
5. 该前置任务按 §10 的同步规则自检：对 react 的影响是“新增能力，react 使用之”，因此 react 的实现需要在该任务合入之后开始。

## 4. API 设计

对齐 Stripe 的 `Elements` / `useStripe` / `useElements` / `<CardElement>` 习惯。命名用 Checkout 语义。

### 4.1 Provider

```tsx
<CheckoutProvider options={createCheckoutOptions}>
  {children}
</CheckoutProvider>
```

- `options` 与 `createCheckout` 的参数同形（`sessionId`、`checkoutClientSecret`、`env`、`hostOrigin`、`locale`、`appearance`、`paymentMethods`、`billingAddress`、`shippingAddress`、`customerAccessSecret`）。
- Provider 在 effect 中调用 `createCheckout`，卸载时调用 `destroy()`。
- 以 `sessionId` + `checkoutClientSecret` + `customerAccessSecret` + `env` + `hostOrigin` 作为“身份”。身份变化时销毁旧实例并创建新实例（JS SDK 规定这些字段创建后不可改）。其余字段见下面的运行时更新。
- 运行时更新：`locale`、`appearance`、`billingAddress`、`shippingAddress` 变化时，Provider 调用 `updateCheckout(patch)`，不重建实例。比较用浅层结构比较，避免每次 render 传新对象造成的重复更新。`paymentMethods` 创建后不可改，变化时记录一次开发期警告，不重建（具体处理见 §11）。
- Strict Mode：每个 effect 运行创建一个 `AbortController`，把 `signal` 传给 `createCheckout`；cleanup 时 abort（尚在创建中）或 `destroy()`（已就绪）。第一轮因此不留 iframe、不泄漏监听，也不会触发重复回调。取消错误（§3a）被识别后静默丢弃，不进入 `error` 状态也不调用 `onError`。
- `createCheckout` 失败时，错误进入 context 的 `error`，并调用 `onError`（Provider 可选 prop）。不抛到 render 阶段。

### 4.2 Hook

```tsx
const { checkout, status, error } = useCheckout();
```

- `checkout`: `CheckoutInstance | null`。`null` 表示尚未就绪。需要底层能力（`getSession`、`refresh`、`getPaymentStatus`、`on`）的商户直接用它。
- `status`: `'loading' | 'ready' | 'error'`（不含 `'destroyed'`：Provider 卸载后不再有可观察的状态，首次发布前已移除）。
- `error`: `CheckoutError | null`。
- Provider 之外调用 `useCheckout` 抛出清晰的英文错误信息（和 Stripe 行为一致）。

补充 hook（仅在有明确使用场景时提供，保持小而精）：
- `useConfirm()`：返回 `{ confirm, isConfirming, outcome, error }`，封装 `checkout.confirm()`，处理 `CHECKOUT_BUSY`、`pending`（返回体与 JS SDK 语义一致，不把 `pending` 当失败），并在卸载后不再 setState。
- `useCheckoutEvent(name, handler)`：订阅 instance 级事件（`paymentResult`、`error`、`warning`、`paymentStateChange`、`expressAvailabilityChange`）。handler 用 ref 保持最新，不因 handler 变化重复订阅。
- 不提供 `useElements()`。Element 的句柄通过组件的 `ref` 或回调获得（见 4.3），避免 Stripe 旧 API 里“全局取 element”的隐式耦合。

### 4.3 Element 组件

```tsx
<CardElement options={...} onReady onChange onFocus onBlur onLoadError ref={ref} />
<CardNumberElement />   <CardExpiryElement />   <CardCvcElement />
<AddressElement options={{ mode: 'billing' }} />
<ExpressCheckoutElement options={...} onAvailabilityChange onReady onLoadError />
```

- 每个组件渲染一个容器 `<div>`，接受 `className`、`id`、`style`，在 effect 中 `checkout.create(type, options).mount(div)`，卸载时 `destroy()`。
- 回调 props（`onReady`、`onChange`、`onFocus`、`onBlur`、`onLoadError`）用 ref 保持最新，不触发重新订阅。
- `options` 变化：能运行时更新的字段走 `element.update(patch)`。创建后不可变的字段（例如 `expressCheckout` 的 `buttonType` / `buttonHeight`，`card` 的 `cardOnFile`、`address` 的 `mode`）变化时销毁并重建 Element。具体哪些字段属于“不可变”由实现时从 js 源码和 `docs/api/api.md` 逐字段核对，并写进测试（见 §8）。
- `ref` 暴露底层 `CheckoutElement`（含 `getState`、`getStatus`、`getAvailableWallets`、`update`）。用 `forwardRef`。React 16.8 兼容。
- 互斥冲突（例如同时渲染 `CardElement` 与 `CardNumberElement`）：js 抛 `ELEMENT_CONFLICT`。React 层不吞掉，转为 `onLoadError` 回调并在开发模式下 console 警告，不让整个树崩溃。
- Provider 尚未就绪时，Element 组件渲染占位容器，等 `checkout` 就绪后再挂载。
- `confirm()` 之前，所有已挂载 Element 的状态由 iframe 内部持有，React 层不读取任何卡值。

### 4.4 导出清单

```
CheckoutProvider, useCheckout, useConfirm, useCheckoutEvent,
CardElement, CardNumberElement, CardExpiryElement, CardCvcElement,
AddressElement, ExpressCheckoutElement,
以及 props 类型，并 re-export js 的公开类型（Appearance、CheckoutError、PaymentOutcome 等）。
```

re-export 类型是为了让商户只 `import` 一个包就够用，避免从两个包里找类型。

## 5. 能力映射（js → react，实现时作为清单逐项勾选）

| js 能力 | react 对应 |
| --- | --- |
| `createCheckout(opts)` | `CheckoutProvider options` |
| `updateCheckout({locale, appearance, billingAddress, shippingAddress})` | Provider props 变化自动同步 |
| `create('card' / 'cardNumber' / 'cardExpiry' / 'cardCvc' / 'address' / 'expressCheckout')` + `mount` / `destroy` | 对应 Element 组件 |
| `element.update` | Element 组件 `options` 变化 |
| `element.on('ready' / 'change' / 'focus' / 'blur' / 'loadError' / 'elementReady' / 'expressAvailabilityChange')` | 组件回调 props |
| `getState` / `getStatus` / `getAvailableWallets` | 组件 `ref` |
| `checkout.confirm(opts)`（含 `onOperation`、`resultTimeoutMs`） | `useConfirm` 或 `checkout.confirm` |
| `checkout.on(...)`（含 warning 重放） | `useCheckoutEvent` |
| `getSession` / `refresh` / `getPaymentStatus` / `getPaymentMethods` | `useCheckout().checkout` 直接调用 |
| `destroy` | Provider 卸载自动调用 |
| `ErrorCode`、全部公开类型 | 从 react 包 re-export |

js 新增公开能力时，必须同步更新这张表（见 §10）。

## 6. 构建与包结构

```
sdk/web/react/
├── package.json        # peerDependencies: react, react-dom, @sunbay/checkout-sdk-js
├── tsconfig.json
├── tsup.config.ts      # esm + cjs + dts，externals 全部 peer，加 "use client" banner
├── vitest.config.ts
├── src/
│   ├── index.ts
│   ├── CheckoutProvider.tsx
│   ├── context.ts
│   ├── hooks/ (useCheckout, useConfirm, useCheckoutEvent)
│   ├── elements/ (createElementComponent 工厂 + 各 Element 组件)
│   └── internal/ (浅比较、ref 回调、开发期警告)
├── test/
├── README.md
└── docs/api.md
```

- 用一个 `createElementComponent(type)` 工厂生成各 Element 组件，避免六份重复逻辑。
- 产物带 `"use client"` 指令，保证在 Next.js App Router 的 Server Component 树里直接引用不报错。
- 仅 ESM + CJS，不出 IIFE。

## 7. Workspace 与发布改动

- `pnpm-workspace.yaml`：加入 `react`，删除 `# - react` 注释。
- 根 `package.json` 的 `build`、`type-check`、`test` 脚本加入 react，顺序 protocol → js → react。新增 `build:react`。
- `scripts/release.sh`：lockstep 从两包扩展到三包，顺序 protocol → js → react。版本升级、build、type-check + test 门禁、`pnpm pack` + `npm publish <tarball>`、tarball 里 `workspace:*` 校验都覆盖 react。新增校验：react tarball 的 `peerDependencies['@sunbay/checkout-sdk-js']` 必须是已发布版本范围，不能含 `workspace:`。dry-run 同步支持。
- `@sunbay/checkout-sdk-js` 在 react 包里是 `peerDependencies` + `devDependencies: workspace:*`。`pnpm pack` 会把 devDependency 的 workspace 剔除，但 peer 里的 `workspace:^` 会被替换，具体写法实现时用 dry-run 验证 tarball 内容（见 §11）。
- 首次发布走 `--tag next`，沿用 AGENTS §4 的两步发布。

## 8. 测试策略

工具：vitest + jsdom + `@testing-library/react`。js 层通过 mock `createCheckout` / `InstanceTransport` 驱动，不起真实 iframe。React 版本矩阵用 pnpm 别名依赖。

单元和组件测试（全部在每个 React 版本上运行）
1. Provider 生命周期：创建成功、创建失败（`INVALID_OPTIONS`、`RUNTIME_LOAD_FAILED`、`PROTOCOL_UNSUPPORTED`）、卸载销毁、身份字段变化重建、非身份字段变化走 `updateCheckout`、浅比较避免重复更新、创建中卸载（丢弃过期结果）。
2. Strict Mode（React 18、19）：双重 effect 下只留一个实例、无泄漏监听、无重复回调。
3. `useCheckout`：Provider 外调用抛错；状态 `loading → ready / error / destroyed`。
4. Element 组件：挂载、卸载销毁、`options` 变化走 `update`、不可变字段变化走重建、回调 props 最新值不重复订阅、`ref` 暴露句柄、互斥冲突转为 `onLoadError`、Provider 未就绪时占位、`className` / `style` / `id` 透传、同类型多次切换显示隐藏。
5. 事件：每个 Element 事件和每个 instance 事件至少一条用例，含 `warning` 重放。
6. `useConfirm`：`succeeded`、`failed`、`canceled`、`pending`（watchdog）、`CHECKOUT_BUSY`、`REQUEST_TIMEOUT` 带 `paymentStateKnown: false`、`onOperation` 回调、卸载后不 setState、`resultTimeoutMs` 透传。
7. Express 钱包可用性变化触发 `onAvailabilityChange`；`getPaymentMethods` 是同步 getter，不做响应式（见 §11a）。
8. SSR：`renderToString` 不报错，不访问 `window`。
9. PCI 不变式：断言 React 层的 props、context、回调参数里不出现卡值字段（对 `change` 事件载荷做字段白名单断言）。
10. 类型测试：`tsd` 或 vitest `expectTypeOf`，覆盖公开 props 类型和 re-export 类型。
11. 导出面快照：公开导出清单快照测试，防止无意的 API 变化。
12. 能力映射一致性测试：`ElementType`、`EventName` 是仅类型导出，运行时不存在，所以用“类型层穷尽检查 + 运行时清单”实现。react 内维护 `const ELEMENT_COMPONENTS: Record<ElementType, ...>` 和 `const INSTANCE_EVENTS: Record<InstanceEventName, true>`，js 新增类型值时 `type-check` 直接报错（类型穷尽）。再用一条测试断言清单与导出的组件一一对应。`ErrorCode`、`WARNING_CODES` 有运行时值，直接断言 react re-export 的集合与 js 一致。不为此改 js 或 protocol。

版本矩阵：React 16.14（`@testing-library/react@12`）、17（`@12`）、18、19（`@16`）。CI 与本地脚本 `pnpm --filter @sunbay/checkout-sdk-react run test:matrix` 逐版本跑完整套件。某版本无法通过时，收窄 peer 范围并在文档里写明，不靠猜测宣称兼容。

端到端（真实环境）
- 在 `test-e2e/` 增加一个 React harness 页面，加载构建后的 react 包，复用现有 Playwright 套件的关键用例：card 整体表单、拆分字段、address、expressCheckout、主题运行时切换、confirm 成功路径（Dev 测试卡，见根 AGENTS.md）、PCI 卡隔离不变式、Strict Mode 下的挂载。
- 运行方式沿用 `test-e2e/RUNNING.md`（`serve:dev`，不是 `npm run dev`）。

覆盖率门槛：行和分支覆盖率不低于 90%，由 vitest coverage 在 CI 中强制。

## 9. 文档

- `react/README.md`：安装（含 peer 说明）、5 分钟接入、Next.js App Router 用法、Stripe 概念对照表。
- `react/docs/api.md`：全部导出的签名与语义，与 `js/docs/api/api.md` 的术语保持一致。
- 迁移说明：从直接使用 `createCheckout` 迁移到 React 包的对照。
- 更新 `sdk/web/AGENTS.md` 的仓库结构图、命令清单、发布章节；重写 `react/AGENTS.md`（去掉占位说明）；更新根 `AGENTS.md` 的项目索引中 `sdk/web/` 一行。

## 10. 同步规则（写入 AGENTS 的提示词）

以下规则同时写入 `sdk/web/AGENTS.md`（新增“JS ↔ React 同步”一节）、`js/AGENTS.md`（置顶提示）、`react/AGENTS.md`。根 `AGENTS.md` 的“Cross-Project Change Flows”新增一条“JS SDK public API change”流程，并在 Working Rules 引用。

> **任何 `js/` 或 `protocol/` 的改动，都必须先判断对 `react/` 的影响，并在同一个任务内完成同步或明确记录“无影响”的理由。**
>
> 触发条件（命中任意一条即视为有影响，必须处理 react）：
> 1. 新增、删除、重命名 `createCheckout` 选项、`CheckoutInstance` / `CheckoutElement` 的方法、事件、`ElementType`、`ElementOptions` 字段、`ErrorCode`、`WARNING_CODES`。
> 2. 改变任何行为语义：`confirm` 的 resolve / reject / `pending` 规则、互斥规则、可否运行时更新（`update` / `updateCheckout`）的字段边界、事件载荷、销毁与幂等语义、`mount` 超时。
> 3. protocol 变更：`PROTOCOL_MAJOR`、命令、事件、Element 类型。
> 4. 公开类型的导出变化。
> 5. 构建或发布变化：版本、peer 范围、`release.sh`。
>
> 同步动作清单：
> - 更新 `react/` 的组件、hook、类型与 re-export。
> - 更新 §5 的能力映射表（`react/docs/api.md` 内）。
> - 增加或修改 react 的测试，尤其是能力映射一致性测试（§8.12）和导出面快照。
> - 判断是否需要 e2e harness 用例。
> - 更新 `react/README.md` 与 `react/docs/api.md`，并更新 `CHANGELOG`。
> - 破坏性变更同时评估 react 的 semver，并在 lockstep 发布时一并发布。
> - 在 js 的提交说明或 PR 描述里写明“React impact: updated / none (reason)”。
>
> 完成前必须运行 `pnpm run build && pnpm run type-check && pnpm run test`（含 react），能力映射一致性测试失败不得合入。

另外加一道机械防线：能力映射一致性测试（§8.12）和导出面快照在 `pnpm test` 中运行，js 新增类型却未同步 react 时测试直接失败。

## 11. 留给实现者的决定

- 已验证（`pnpm release 0.0.0-dryrun.1 --dry-run`）：`pnpm pack` 把 peer 里的 `workspace:^` 替换为 `^<version>`（0.4.0 时为 `^0.4.0`，dry-run 时为 `^0.0.0-dryrun.1`），沿用 `^`。devDependencies 里的 `workspace:*` 也被替换为精确版本，tarball 中不残留 `workspace:`。
- Element 选项里“创建后不可变”的字段清单，实现时逐字段核对 js 源码。
- `paymentMethods` 变化时的处理（只警告还是重建实例），实现时按 js 实际约束选择，并写进文档和测试。
- 覆盖率工具细节（v8 或 istanbul）。
- 首个 lockstep 版本号（react 加入后三包同版本，建议下一个 minor）。

## 11a. 评审后补充的决定（作者的决定，非用户确认）

- **Strict Mode 与 secret 复用**：采用 §3a 的 `signal` 取消，不再做“推迟销毁”或跨 effect 缓存 Promise。Strict Mode 下会发生一次“创建、取消、再创建”，第二次创建需要同一个 `checkoutClientSecret` 能再次 `initialize`。用户记得这是允许的，实现第一步仍用 Dev 环境做一次探针确认。若不允许，则在 React 层回退为按身份缓存进行中的 Promise 的方案。
- **`warning` 重放**：Provider 只订阅一次 `warning`，缓冲后向外分发。Provider 提供可选 prop `onWarning`，`useCheckoutEvent('warning', ...)` 也从 Provider 的分发中读取（含已缓冲的告警，只重放给每个订阅者一次）。这是对 §4.1 的补充公开 API。
- **`getPaymentMethods`**：保持同步 getter，通过 `useCheckout().checkout.getPaymentMethods()` 调用，不做响应式，不增加 hook。需要钱包可用性时用 `ExpressCheckoutElement` 的 `onAvailabilityChange`。
- **身份变化**：`status` 回到 `loading`，`checkout` 为 `null`，已挂载的 Element 随旧实例卸载，新实例就绪后重新挂载。Provider 不提供 `onReady`，就绪通过 `useCheckout().status` 观察。
- **挂载失败的映射**：`mount()` 的拒绝和 `loadError` 事件都映射到 `onLoadError`（`RUNTIME_LOAD_FAILED`、`ELEMENT_CONFLICT`，以及同一 Element 的 `loadError` 事件去重后只回调一次）。因卸载或 Strict Mode 取消导致的 `INSTANCE_DESTROYED` 视为静默取消，不回调。测试 §8.2 断言 Strict Mode 下 `onLoadError` 调用次数为 0。

## 12. 方案对比（已选）

| 方案 | 取舍 | 结论 |
| --- | --- | --- |
| A. 组件 + hooks（Stripe 风格） | 最贴近 Stripe 与主流习惯，生命周期、互斥、Strict Mode 由库管理。组件内部逻辑比纯 hooks 复杂。 | **已选（用户确认）** |
| B. 仅 hooks | 灵活，但每个商户要重复写挂载、销毁、互斥处理的样板，且容易写错。 | 不选 |

`js` 依赖形态：`peerDependency`（Stripe 方式，用户确认）。理由：商户项目里只有一份 js SDK，类型一致，商户同时直接调用 `createCheckout` 时不会出现双实例。代价是商户要多安装一个包。

React 版本范围：`>=16.9 <20`，由版本矩阵测试支撑（16.14、17、18、19）。收窄原因：异步 `act` 自 16.9 起才有，测试套件无法在 16.8 上运行；库代码本身只用 16.8 的 API，但未经测试的版本不声明支持。

Strict Mode 的处理位置：js 层补取消能力（`signal` + 统一取消码），React 层只在 cleanup 中使用它（用户确认）。备选是只在 React 层用推迟销毁加 Promise 缓存，但它绕开了 js 层本身的缺口，且 Vue、Angular、原生商户仍会遇到同样问题，所以不选。

## 13. 待确认

- 同一个 `checkoutClientSecret` 重复 `initialize`：**已确认可以**（2026-11-30，Dev）。探针 `test-e2e/tests/c10-secret-reuse.spec.ts`（`C10-01`）用同一组 `sessionId` + `checkoutClientSecret` 先 `createCheckout`，`destroy` 后再次 `createCheckout`，第二次成功，`getSession()` 返回同一个 `sessionId`。Task 6 按主方案实现，不需要 §11a 的回退方案。
  - 附注：运行时 Dev 的 `/v2/checkout/session/create` 要求请求体带 `transactionRequestId`（缺失时返回 `C16 Parameter cannot be empty:txnReqId`），而 `test-e2e/server/server.mjs` 有意不传，所以当前所有依赖真实会话的 e2e 用例都会失败。本次探针在本地临时加上该字段运行，未提交该改动，需另行决定。
