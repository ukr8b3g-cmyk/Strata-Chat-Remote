"""Local GGUF management. No paths supplied by the client, no traversal of reparse points."""
from pathlib import Path
import os,stat,secrets

def stamp(path):
    s=path.lstat()
    return s.st_dev,s.st_ino,s.st_size,s.st_mtime_ns

def owned(root,path):
    try:
        if not path.is_relative_to(root) or path.suffix.lower()!='.gguf':return False
        if not path.is_file() or path.stat().st_nlink!=1:return False
        for p in [path,*path.parents]:
            if getattr(p.lstat(),'st_file_attributes',0)&stat.FILE_ATTRIBUTE_REPARSE_POINT:return False
            if p==root.parent:break
        return path.resolve().is_relative_to(root.resolve())
    except (OSError,ValueError):return False

def snapshot(root):
    return {secrets.token_hex(16):(p,stamp(p)) for p in root.rglob('*') if owned(root,p)}

def remove(root,entries,request,protected):
    token=request.get('token')
    if request.get('confirmed') is not True or not isinstance(token,str) or token not in entries:
        raise ValueError('削除対象を選び直してください。')
    path,before=entries[token]
    if not owned(root,path) or stamp(path)!=before or request.get('name')!=path.name:
        raise ValueError('ファイルが変更されました。一覧を更新してください。')
    if path.resolve() in protected:raise ValueError('使用中です。先にメモリから解放してください。')
    path.unlink()
    del entries[token]
