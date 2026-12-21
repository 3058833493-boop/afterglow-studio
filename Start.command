#!/bin/zsh
cd -- "$(dirname -- "$0")" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v python3 >/dev/null; then
  echo "请先安装 Python 3.9 或更高版本。"
  read -r "answer?按回车键关闭"
  exit 1
fi
echo "Afterglow Studio · 正式版 · 首次启动请保留此窗口，按 Control + C 关闭服务。"
python3 -B studio.py --open || { read -r "answer?启动失败，按回车键关闭"; exit 1; }
