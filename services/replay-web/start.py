"""Limit the worker environment to the dedicated account and its own directories."""
import os

node = '/opt/node-v26.12.1-linux-x64/bin/node'
keys = ('STATE_DIRECTORY', 'RUNTIME_DIRECTORY', 'PLAYWRIGHT_BROWSERS_PATH',
        'WT_GAIJIN_EMAIL', 'WT_GAIJIN_PASSWORD')
env = {k: os.environ[k] for k in keys if k in os.environ}
os.execve(node, [node, 'worker.mjs'], env)
