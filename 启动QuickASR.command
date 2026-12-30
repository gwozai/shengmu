#!/bin/zsh
cd "${0:A:h}" || exit 1
export SHENGMU_PORT="${SHENGMU_PORT:-8765}"
url="http://127.0.0.1:${SHENGMU_PORT}/"
if curl -fsS --max-time 2 "${url}index.html" 2>/dev/null | grep -q '<title>QuickASR · 语音转字幕</title>'; then
  open "$url"
  exit 0
fi
if command -v docker >/dev/null && docker compose version >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
  echo "正在用 Docker 启动 QuickASR…"
  docker compose up -d --wait || exit 1
  open "$url"
  exit 0
fi
echo 'Docker 未运行，改用 Python 启动本地服务。'
python_bin=/opt/anaconda3/bin/python
if [[ ! -x "$python_bin" ]]; then
  python_bin=$(command -v python3)
fi
if [[ -z "$python_bin" ]]; then
  echo '本机未找到 Python 3。'
  exit 1
fi
echo "QuickASR 正在启动，网址为 $url"
echo '请保留此窗口。使用完毕后按 Control+C 停止。'
(
  for attempt in {1..30}; do
    if curl -fsS --max-time 1 "${url}index.html" 2>/dev/null | grep -q '<title>QuickASR · 语音转字幕</title>'; then
      open "$url"
      break
    fi
    sleep 0.2
  done
) &
exec "$python_bin" -m http.server "$SHENGMU_PORT" --bind 127.0.0.1 --directory web
