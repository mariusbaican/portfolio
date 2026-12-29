"""Makes the pictures between the rendered ones, so the film has three times as many without three times the rendering. Needs numpy and opencv-python-headless. Run: python film/between.py
The scene stands still apart from the car, so where each pixel goes can be worked out from its distance and the positions scene.py wrote down, instead of being guessed from the pictures.
film/out/frames/NNNN.png and .npz -> film/out/all/NNNN.png, numbered in thirds of a frame."""
import json, os, shutil, sys
from concurrent.futures import ProcessPoolExecutor
import cv2, numpy as np

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out'); FRAMES, ALL = os.path.join(OUT, 'frames'), os.path.join(OUT, 'all'); P = json.load(open(os.path.join(OUT, 'where.json'))); STEPS, WHERE = P['steps'], P['where']
KEYS = sorted(int(f[:4]) for f in os.listdir(FRAMES) if f.endswith('.png')); H, W = cv2.imread(os.path.join(FRAMES, f'{KEYS[0]:04d}.png')).shape[:2]; yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
def key(n): z = np.load(os.path.join(FRAMES, f'{n:04d}.npz')); return cv2.imread(os.path.join(FRAMES, f'{n:04d}.png')), z['depth'].astype(np.float64), z['car'], WHERE[n * STEPS]
def lens(w): return w['lens'] * H, W / 2 - w['shift'] * H, H / 2  # pixels per unit of slope, and the optical middle


def move(k,to):
    """Pixel offsets of everything in key k, and its depth, as seen at another moment."""
    _,z,car,w=k; f,cx,cy=lens(w); P=np.stack([(xx+.5-cx)/f*z,-(yy+.5-cy)/f*z,-z,np.ones_like(z)],-1).reshape(-1,4)
    A=np.linalg.inv(np.array(to['cam'])); C=np.array(w['cam']); still=A@C; drive=A@np.array(to['car'])@np.linalg.inv(np.array(w['car']))@C
    Q=np.where(car.reshape(-1,1),P@drive.T,P@still.T); f,cx,cy=lens(to); d=np.maximum(-Q[:,2],.01); X=Q[:,0]/d*f+cx-.5; Y=cy-Q[:,1]/d*f-.5
    return X.astype(np.float32),Y.astype(np.float32),d


def look(img,f): return cv2.remap(img,xx+f[...,0],yy+f[...,1],cv2.INTER_CUBIC,borderMode=cv2.BORDER_REPLICATE)


def land(k,to):
    X,Y,z=move(k,to); x0,y0=np.floor(X).astype(int),np.floor(Y).astype(int); every=np.arange(H*W); idx=[];src=[]
    for ox in (0,1):
        for oy in (0,1): x,y=x0+ox,y0+oy; ok=(x>=0)&(x<W)&(y>=0)&(y<H); idx.append((y*W+x)[ok]); src.append(every[ok])
    idx,src=np.concatenate(idx),np.concatenate(src); o=np.argsort(-z[src],kind='stable'); best=np.full(H*W,-1); best[idx[o]]=src[o]
    hit=best>=0; f=np.zeros((H*W,2),np.float32); f[hit]=np.stack([xx.ravel()-X,yy.ravel()-Y],1)[best[hit]]; depth=np.full(H*W,1e9,np.float32); depth[hit]=z[best[hit]]; f,depth,hit=f.reshape(H,W,2),depth.reshape(H,W),hit.reshape(H,W)
    # soft edges belong to what is in front: each pixel follows the nearest surface among its neighbours
    bf,bd=f.copy(),depth.copy()
    for dy in (-1,0,1):
        for dx in (-1,0,1): s=np.roll(depth,(dy,dx),(0,1)); m=s<bd*.97; bd=np.where(m,s,bd); bf[m]=np.roll(f,(dy,dx),(0,1))[m]
    return bf,hit,bd


def between(a,b,t,to):
    fa,ha,za=land(a,to); fb,hb,zb=land(b,to); A,B=look(a[0],fa).astype(np.float32),look(b[0],fb).astype(np.float32)
    def clean(k,f,z):  # background pixels right beside something nearer carry some of its colour
        near=cv2.erode(k[1].astype(np.float32),np.ones((5,5)),borderType=cv2.BORDER_REPLICATE); there=cv2.remap(near,xx+f[...,0],yy+f[...,1],cv2.INTER_NEAREST,borderMode=cv2.BORDER_REPLICATE); return np.where(z>there*1.06,.004,1.)
    ha,hb=ha*clean(a,fa,za),hb*clean(b,fb,zb)
    wa=(1-t)*ha*np.where((hb>0)&(za>zb*1.03),.01,1); wb=t*hb*np.where((ha>0)&(zb>za*1.03),.01,1); w=wa+wb; out=((A*wa[...,None]+B*wb[...,None])/np.maximum(w,1e-6)[...,None]).clip(0,255).astype(np.uint8)
    hole=(w<1e-6).astype(np.uint8); return (cv2.inpaint(out,hole,3,cv2.INPAINT_TELEA) if hole.any() else out),hole.mean()


def pair(ab):
    a, b = ab; shutil.copy(os.path.join(FRAMES, f'{a:04d}.png'), os.path.join(ALL, f'{a * STEPS:04d}.png'))
    if b is None: return
    A, B, first = key(a), key(b), b - 1  # between two frames further apart nothing moved until the last one: scene.py leaves out repeats
    for k in range(1, STEPS): n = first * STEPS + k; cv2.imwrite(os.path.join(ALL, f'{n:04d}.png'), between(A, B, k / STEPS, WHERE[n])[0])


if __name__ == '__main__':
    shutil.rmtree(ALL, ignore_errors=True); os.makedirs(ALL)
    with ProcessPoolExecutor(5) as pool: list(pool.map(pair, zip(KEYS, KEYS[1:] + [None])))
    print(len(KEYS), 'rendered ->', len(os.listdir(ALL)), 'pictures')
