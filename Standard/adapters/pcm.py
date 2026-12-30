"""Uncompressed mono input for the built-in speech.cpp device; no third-party decoder."""
import array
import math
import struct
import sys

_HEADER=struct.Struct('<4sI8sIHHIIHH4sI')
_RATES=(8000,11025,12000,16000,22050,24000,32000,44100,48000,88200,96000,176400,192000)
class Mono:
    __slots__=('data','rate')
    def __init__(self, data, rate):
        self.data=data
        self.rate=rate

def unpack(data):
    """Return (handled, audio). Leave unknown containers and RIFF chunks to the optional decoder."""
    if len(data)<=44 or sys.byteorder!='little':
        return False,None
    tag,sz,fmt,flen,codec,channels,rate,speed,align,depth,block,count=_HEADER.unpack_from(data)
    if (tag!=b'RIFF' or sz+8!=len(data) or fmt!=b'WAVEfmt ' or flen!=16 or channels!=1
        or rate not in _RATES or count+44!=len(data) or block!=b'data' or
        (codec,depth) not in ((1,16),(3,32)) or align*8!=depth or speed!=rate*align or count%align):
        return False,None
    payload=memoryview(data)[44:]
    if codec==1:
        pcm=array.array('f',map((1/32768).__mul__,payload.cast('h')))
    else:
        pcm=array.array('f')
        pcm.frombytes(payload)
        if not math.isfinite(sum(pcm)):
            raise ValueError("音声サンプルの値が範囲外です。")
    high,low=max(pcm),min(pcm)
    if high>1.0 or low< -1.0:
            raise ValueError("音声サンプルの値が範囲外です。")
    if high<.0001 and low>-.0001:
        return True,None
    return True,Mono(pcm,rate)

def chunks(clip):
    pcm,rate=clip.data,clip.rate
    start=0
    while len(pcm)-start>20*rate:
        # Look for a low-energy interval in the same 14–19s window as the standard decoder.
        width=round(rate*.04)
        def energy(i):
            return sum(x*x for x in pcm[i:i+width])
        at=min(range(start+14*rate,start+19*rate-width+1,width),key=energy)+width//2
        yield Mono(pcm[start:at],rate)
        start=at
    yield Mono(pcm[start:] if start else pcm,rate)
