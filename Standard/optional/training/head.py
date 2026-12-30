"""Read only the verified frozen Q4_K_M, and give its shared output a name for the experiment."""
from contextlib import contextmanager
from pathlib import Path
import struct
import tempfile
import shutil
import numpy as np
import gguf
from core.config import digest
from core.standalone import ASSETS

def load_head(path):
    if digest(path)!=ASSETS["standardLLM"]["sha"]:
        raise ValueError("This experiment is for the catalogued Standard Q4_K_M only")
    reader=gguf.GGUFReader(path,mode="r")
    found={t.name:t for t in reader.tensors}
    t=found["token_embd.weight"]
    if (reader.fields["general.architecture"].contents()!="qwen35" or
        "output.weight" in found or t.tensor_type.name!="Q6_K" or
        tuple(t.shape)!=(2560,248320)):
        raise ValueError("Unexpected output projection")
    return reader,t

def _copy(src,dest,n):
    while n:
        buf=src.read(min(n,16*1024**2))
        if not buf:
            raise ValueError("Short GGUF read")
        dest.write(buf)
        n-=len(buf)

@contextmanager
def named_output(base,work):
    """Qwen3.5 ties the input and the output. Never send output deltas to token lookup.

    Add an independent, byte-identical Q6_K head to a disposable file. The original
    remains read-only, no conversion of base tensors or tokenizer metadata occurs.
    """
    reader,t=load_head(base)
    size=base.stat().st_size
    align=int(reader.alignment)
    start=int(reader.data_offset)
    # A directory entry ends with an unsigned 64-bit tensor offset.
    last=reader.tensors[-1]
    end=int(last.field.offset)+8+len(last.name.encode())+4+8*len(last.shape)+4+8
    if end>start or start-end>=align:
        raise ValueError("Unexpected tensor directory")
    with tempfile.TemporaryDirectory(prefix="untied-",dir=work) as folder:
        dest=Path(folder)/base.name
        if shutil.disk_usage(folder).free<size+t.n_bytes+64*1024**2:
            raise ValueError("Insufficient temporary space")
        with base.open("rb") as src, dest.open("xb") as out:
            header=bytearray(src.read(end))
            if header[:8]!=b"GGUF\x03\x00\x00\x00" or struct.unpack_from("<Q",header,8)[0]!=len(reader.tensors):
                raise ValueError("Unexpected header")
            struct.pack_into("<Q",header,8,len(reader.tensors)+1)
            name=b"output.weight"
            new_offset=(size-start+align-1)//align*align
            info=struct.pack("<Q",len(name))+name+struct.pack("<IQQIQ",2,*map(int,t.shape),int(t.tensor_type),new_offset)
            out.write(header)
            out.write(info)
            out.write(bytes((-out.tell())%align))
            new_start=out.tell()
            src.seek(start)
            _copy(src,out,size-start)
            out.write(bytes(new_start+new_offset-out.tell()))
            src.seek(int(t.data_offset))
            _copy(src,out,int(t.n_bytes))
        if dest.stat().st_size!=new_start+new_offset+t.n_bytes:
            raise IOError("Invalid temporary head")
        yield dest

def save_lora(path,a,b,active):
    # A: rank x hidden, B: vocab x rank. GGUF records dimensions in the opposite order.
    dimensions,rank=a.shape[1],a.shape[0]
    if dimensions!=2560 or b.shape!=(len(active),rank) or not np.isfinite(a).all() or not np.isfinite(b).all():
        raise ValueError("Invalid adapter")
    if path.exists():
        raise FileExistsError(path)
    delta=np.zeros((248320,rank),dtype=np.float16)
    delta[active]=b.astype(np.float16)
    writer=gguf.GGUFWriter(path,"qwen35")
    try:
        writer.add_string("general.type","adapter")
        writer.add_string("adapter.type","lora")
        writer.add_float32("adapter.lora.alpha",float(rank))
        writer.add_string("general.name","Standard offline dialogue experiment")
        writer.add_string("standard.frozen_sha256",ASSETS["standardLLM"]["sha"])
        writer.add_tensor("output.weight.lora_a",np.ascontiguousarray(a,dtype=np.float16))
        writer.add_tensor("output.weight.lora_b",delta)
        writer.write_header_to_file()
        writer.write_kv_data_to_file()
        writer.write_tensors_to_file()
    finally:
        writer.close()
