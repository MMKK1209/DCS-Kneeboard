# GitHub 工作流

本项目以 [MMKK1209/DCS-Kneeboard](https://github.com/MMKK1209/DCS-Kneeboard) 的 `master` 为集成分支，远程仓库名为 `origin`。

- 开始新任务前运行 `git fetch origin`，从最新的 `origin/master` 创建 `codex/<任务名>` 分支。如果任务已有分支或 PR，继续使用对应分支。
- 在工作分支完成修改和相关检查后，提交本次任务的文件，运行 `git push -u origin HEAD` 将分支推送到 GitHub。
- 以 `master` 为目标创建或更新 PR，在交付时附上 PR 链接和检查结果。PR 合并后，在本地 `master` 上运行 `git pull --ff-only origin master` 同步结果。
