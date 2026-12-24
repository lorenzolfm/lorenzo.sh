# Pushes the image and pins it on homelab's main, or through a pull request when
# main refuses the push. A rerun is safe.
shopt -s inherit_errexit
: "${DOCKERHUB_USERNAME:?}" "${DOCKERHUB_TOKEN:?}" "${HOMELAB_REPO_TOKEN:?}"
homelab_deploy_key="${HOMELAB_DEPLOY_KEY:-}"
unset HOMELAB_DEPLOY_KEY

repository=docker.io/lorenzolfm/lorenzosh
manifest=apps/lorenzosh/app.yaml
sha="$(git rev-parse --verify HEAD)"
work="$(mktemp --directory)"
trap 'rm --recursive --force -- "$work"' EXIT
export REGISTRY_AUTH_FILE="$work/auth.json"

registry() {
  skopeo --tmpdir "$work" --command-timeout 5m "$@"
}

is_ancestor() {
  git merge-base --is-ancestor "$1" "$2" 2>/dev/null
}

built="$(registry inspect --config "docker-archive:$IMAGE" \
  | jq --raw-output '.config.Labels["org.opencontainers.image.revision"]')"
if [[ $built != "$sha" ]]; then
  echo "the image was built from $built, not from $sha" >&2
  exit 1
fi

registry login --username "$DOCKERHUB_USERNAME" --password-stdin docker.io <<<"$DOCKERHUB_TOKEN"
unset DOCKERHUB_USERNAME DOCKERHUB_TOKEN
registry copy --retry-times 3 --quiet --insecure-policy --digestfile "$work/digest" \
  "docker-archive:$IMAGE" "docker://$repository:$sha"
digest="$(<"$work/digest")"
if [[ ! $digest =~ ^sha256:[0-9a-f]{64}$ ]]; then
  echo "the push of $sha gave no digest: $digest" >&2
  exit 1
fi

export GH_TOKEN="$HOMELAB_REPO_TOKEN" GIT_TERMINAL_PROMPT=0
unset HOMELAB_REPO_TOKEN
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=credential.https://github.com.helper
export GIT_CONFIG_VALUE_0='!gh auth git-credential'

homelab="$work/homelab"
timeout 2m git clone --quiet --depth 1 --branch main https://github.com/lorenzolfm/homelab.git "$homelab"
pin="$(sed --quiet --regexp-extended \
  "s|^ +image: $repository:([0-9a-f]{40})@sha256:[0-9a-f]{64}\$|\1|p" "$homelab/$manifest")"
if [[ ! $pin =~ ^[0-9a-f]{40}$ ]]; then
  echo "$manifest must pin one $repository image by commit and digest" >&2
  exit 1
fi
if [[ $pin == "$sha" ]]; then
  echo "homelab already pins $sha"
  exit
fi
# A rerun of an old commit must not roll the site back.
if ! is_ancestor "$pin" "$sha"; then
  timeout 2m git fetch --quiet --no-tags https://github.com/lorenzolfm/lorenzo.sh.git refs/heads/main
  if is_ancestor "$sha" "$pin" && is_ancestor "$pin" FETCH_HEAD; then
    echo "homelab already pins $pin, which is newer than $sha"
    exit
  fi
  echo "homelab pins $pin, which is not in the history of $sha: not deploying" >&2
  exit 1
fi

cd "$homelab"
HOMELAB_DEPLOY_KEY="$homelab_deploy_key" python3 .github/scripts/image_deploy.py --app lorenzosh --source lorenzolfm/lorenzo.sh \
  --sha "$sha" --pin "$manifest=$repository@$digest"
