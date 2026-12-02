#!/usr/bin/env bash
#
# scripts/release.sh — 一键发布 @sunbay/checkout-sdk-protocol + js + react
#
# 版本策略：lockstep（三包始终同版本号）。传入一个目标版本，三包一起升并发布。
#
# 为什么不是直接 `pnpm publish`：
#   1. 本机全局 ~/.npmrc 的 registry 指向淘宝镜像（只读），`pnpm publish` 会误发到镜像并
#      401/404。必须显式指向官方 registry。
#   2. js 包依赖 `@sunbay/checkout-sdk-protocol: workspace:*`，发布时必须替换成实际版本，
#      否则商户 `npm install` 解析不了 `workspace:*`。
#   正解：`pnpm pack`（自动把 workspace:* 换成已发布的实际版本）生成 tarball，
#        再 `npm publish <tarball>`（命令行显式 registry + token 认证）。
#
# 鉴权：环境变量 SUNBAY_NPM_TOKEN（granular token，Read+Write + Bypass 2FA）。
#      脚本绝不打印 token、不写盘持久化 .npmrc。
#
# 用法：
#   SUNBAY_NPM_TOKEN=... bash scripts/release.sh <version> [--dry-run] [--tag <name>]
#   （--dry-run 与 --tag <name> 可在 version 之后以任意顺序出现）
#   例：bash scripts/release.sh 0.0.3
#       bash scripts/release.sh 0.0.3 --dry-run   # 只 build+pack 校验，不实发
#       bash scripts/release.sh 0.0.3 --tag next  # 发布到 dist-tag next（默认 latest）
#   --tag：仅在显式传入时才给 npm publish 追加 --tag；不传则行为不变（latest）。
#         建议先 --tag next 发布，待托管运行时上线后再用 npm dist-tag add 提升为 latest。
#
set -euo pipefail

REGISTRY="https://registry.npmjs.org"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

USAGE="用法: bash scripts/release.sh <version> [--dry-run] [--tag <name>]"
VERSION="${1:-}"
DRY_RUN=false
TAG=""
if [[ $# -gt 0 ]]; then shift; fi
while [[ $# -gt 0 ]]; do
    case "$1" in
        --dry-run)
            DRY_RUN=true
            shift
            ;;
        --tag)
            if [[ $# -lt 2 ]]; then
                echo "错误: --tag 需要一个参数" >&2
                echo "$USAGE" >&2
                exit 1
            fi
            TAG="$2"
            shift 2
            ;;
        *)
            echo "错误: 未知参数 '$1'" >&2
            echo "$USAGE" >&2
            exit 1
            ;;
    esac
done

if [[ -z "$VERSION" ]]; then
    echo "$USAGE" >&2
    exit 1
fi
if ! [[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]]; then
    echo "错误: 版本号 '$VERSION' 不是合法 semver" >&2
    exit 1
fi
if [[ -n "$TAG" ]]; then
    if ! [[ "$TAG" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*$ ]]; then
        echo "错误: dist-tag '$TAG' 不合法（仅允许字母数字及 . _ -，且以字母数字开头）" >&2
        exit 1
    fi
    if [[ "$TAG" =~ ^v?[0-9]+\.[0-9]+\.[0-9]+([-+].*)?$ ]]; then
        echo "错误: dist-tag '$TAG' 形似 semver 版本号，npm 不允许" >&2
        exit 1
    fi
fi
if [[ "$DRY_RUN" == false && -z "${SUNBAY_NPM_TOKEN:-}" ]]; then
    echo "错误: 未设置 SUNBAY_NPM_TOKEN（发布需要）。dry-run 可免。" >&2
    exit 1
fi

echo "==> 目标版本（lockstep）: $VERSION  ${DRY_RUN:+（dry-run）}${TAG:+  dist-tag: $TAG}"

# 1) 三包版本号升到目标版本（lockstep）
for pkg in protocol js react; do
    node -e "const f='$pkg/package.json';const p=require('./'+f);p.version='$VERSION';require('fs').writeFileSync(f,JSON.stringify(p,null,4)+'\n')"
    echo "    $pkg/package.json → $VERSION"
done

# 2) 全量 build（protocol → js → react；js 的 __SDK_VERSION__ 随 package.json 注入）
echo "==> build"
pnpm --filter @sunbay/checkout-sdk-protocol run build >/dev/null
pnpm --filter @sunbay/checkout-sdk-js run build >/dev/null
pnpm --filter @sunbay/checkout-sdk-react run build >/dev/null
echo "    build ok"

# 3) 校验门禁（type-check + test），失败即止
echo "==> type-check + test"
pnpm -r run type-check >/dev/null
pnpm --filter @sunbay/checkout-sdk-js run test >/dev/null
pnpm --filter @sunbay/checkout-sdk-react run test >/dev/null
echo "    gates ok"

# 收集所有 tarball 路径；无论成功或失败（EXIT）都清理，绝不遗留 .tgz
TARBALLS=()
cleanup() {
    local f
    for f in ${TARBALLS[@]+"${TARBALLS[@]}"}; do rm -f "$f"; done
}
trap cleanup EXIT

# pack_check_pkg：pnpm pack（替换 workspace:*）并校验 tarball；成功后把绝对路径追加到 TARBALLS。
# 失败直接 exit（EXIT trap 会清理已收集的 tarball），此时尚未发布任何包。
pack_check_pkg() {
    local dir="$1" name="$2"
    local out tgz
    out="$(cd "$dir" && pnpm pack 2>/dev/null | tail -1)"
    tgz="$ROOT/$dir/$(basename "$out")"
    TARBALLS+=("$tgz")
    if [[ ! -f "$tgz" ]]; then
        echo "错误: $name pnpm pack 未产出 tarball" >&2
        exit 1
    fi
    # 校验 tarball 内 version 与内部依赖：js 的 protocol 依赖须为精确 $VERSION；
    # react 对 js 的 peer 须为 ^$VERSION；缺失/workspace:/其他范围均失败
    local info
    info="$(tar -xzOf "$tgz" package/package.json | VERSION="$VERSION" node -e "
const p=JSON.parse(require('fs').readFileSync(0));
const V=process.env.VERSION;
const spec={
  '@sunbay/checkout-sdk-js':{label:'protocol-dep',val:p.dependencies?.['@sunbay/checkout-sdk-protocol'],want:V},
  '@sunbay/checkout-sdk-react':{label:'js-peer',val:p.peerDependencies?.['@sunbay/checkout-sdk-js'],want:'^'+V}
}[p.name];
let out=p.version;
let bad=p.version!==V;
if(spec){out+=' | '+spec.label+'='+(spec.val??'(none)');if(spec.val!==spec.want)bad=true;}
if(['dependencies','peerDependencies','optionalDependencies'].some(k=>Object.values(p[k]||{}).some(v=>String(v).startsWith('workspace:'))))bad=true;
console.log(out+(bad?' | CHECK-FAILED':''));")" || {
        echo "错误: $name tarball 无法读取/解析" >&2
        exit 1
    }
    echo "    $name tarball: $info"
    if [[ "$info" == *"CHECK-FAILED"* ]]; then
        echo "错误: $name tarball 校验失败（版本不符、内部依赖缺失/范围不符或含 workspace:）；未发布任何包" >&2
        exit 1
    fi
}

# publish_tgz：npm publish 一个已校验的 tarball（绕镜像+token）
publish_tgz() {
    local tgz="$1" name="$2"
    # 仅在显式传入 --tag 时追加（默认 latest，行为不变）
    local tag_args=()
    [[ -n "$TAG" ]] && tag_args=(--tag "$TAG")
    if [[ "$DRY_RUN" == true ]]; then
        echo "    [dry-run] 跳过 npm publish $name@$VERSION"
        echo "    [dry-run] 将执行: npm publish \"$tgz\" --registry \"$REGISTRY\" --//registry.npmjs.org/:_authToken=<redacted> --access public${TAG:+ --tag \"$TAG\"}"
    else
        npm publish "$tgz" \
            --registry "$REGISTRY" \
            --//registry.npmjs.org/:_authToken="$SUNBAY_NPM_TOKEN" \
            --access public ${tag_args[@]+"${tag_args[@]}"} >/dev/null
        echo "    + 已发布 $name@$VERSION${TAG:+（dist-tag: ${TAG}）}"
    fi
}

# 4) 阶段一：先 pack + 校验全部三包（任一失败则整体中止，尚未发布任何包）
echo "==> pack + check（protocol → js → react）"
pack_check_pkg protocol "@sunbay/checkout-sdk-protocol"
pack_check_pkg js "@sunbay/checkout-sdk-js"
pack_check_pkg react "@sunbay/checkout-sdk-react"

# 5) 阶段二：按序发布（protocol → js → react；后者依赖前者的已发布版本）
echo "==> publish（protocol → js → react）"
publish_tgz "${TARBALLS[0]}" "@sunbay/checkout-sdk-protocol"
publish_tgz "${TARBALLS[1]}" "@sunbay/checkout-sdk-js"
publish_tgz "${TARBALLS[2]}" "@sunbay/checkout-sdk-react"

echo ""
if [[ "$DRY_RUN" == true ]]; then
    echo "✓ dry-run 完成（未实发）。三包 package.json 已升到 ${VERSION}，请按需还原：git checkout protocol/package.json js/package.json react/package.json"
else
    echo "✓ 发布完成: protocol@$VERSION + js@$VERSION + react@$VERSION"
    echo "  后续: 1) git 提交三包 package.json 版本改动并 push"
    echo "        2) checkout 仓 bump 依赖到 ^$VERSION 并 npm install 锁 lockfile（见 checkout AGENTS.md）"
    echo "        3) npm 索引传播有几分钟延迟，稍后可 npm view @sunbay/checkout-sdk-js version 复查"
fi
