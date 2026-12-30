"""Local-only setup. A discovery response is a hint, never an authorization."""
import ipaddress
import json
import re
import socket
import time
from urllib.parse import urlsplit

LAN = [ipaddress.ip_network(x) for x in ('10.0.0.0/8','172.16.0.0/12','192.168.0.0/16','127.0.0.0/8')]

def address(raw):
    try:
        ip = ipaddress.IPv4Address(str(raw).strip())
        if any(ip in net for net in LAN):
            return str(ip)
    except ValueError:
        pass
    raise ValueError('このPCの 127.0.0.1 またはLAN内のIPv4アドレスを指定してください。')

def endpoint(value, port):
    if not isinstance(value,str):
        raise ValueError('接続先を確認してください。')
    url = urlsplit(value.strip() if '://' in value else 'http://'+value.strip())
    if url.scheme!='http' or url.username is not None or url.query or url.fragment or url.path.rstrip('/') not in ('','/v1'):
        raise ValueError('http:// から始まるAPIベースURLかIPv4アドレスを入力してください。')
    host=address(url.hostname)
    port=url.port if url.port is not None else (80 if '://' in value else port)
    if type(port)!=int or not 1<=port<=65535:
        raise ValueError('ポート番号を確認してください。')
    return host,port

def discover(destinations=('255.255.255.255','127.0.0.1')):
    found={}
    with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as sock:
        sock.setsockopt(socket.SOL_SOCKET,socket.SO_BROADCAST,1)
        sock.bind(('',0))
        for dest in destinations:
            try: sock.sendto(b'STRATA-CHAT-DISCOVER-1',(dest,49374))
            except OSError: pass
        end=time.monotonic()+1.4
        sock.settimeout(.2)
        while time.monotonic()<end and len(found)<24:
            try:
                buf,(ip,_)=sock.recvfrom(512)
                row=json.loads(buf)
                if row['service']!='StrataSwitch1' or not re.fullmatch('[a-f0-9]{32}',row['id']): continue
                host,port=endpoint(address(ip),row['port'])
                found[host]=dict(host=host,port=port,id=row['id'])
            except (ValueError,KeyError,TypeError,OSError): pass
    return list(found.values())
