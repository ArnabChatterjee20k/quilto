# quilto-faces

Finds where faces are in a small picture, so photos can be cropped around them. It says nothing else about a face: not whose it is, and no age, sex or mood. It runs on the device only.

## The network

It runs [YuNet](https://github.com/ShiqiYu/libfacedetection.train), a very small network by Shiqi Yu, under the BSD 3-Clause license. The license's text is in `apps/web/public/licenses/yunet.txt`, so it comes with the app.

`src/weights.f16` holds the weights of `onnx/yunet_n_dynamic.onnx` at commit `3e238d4f3653cfcc0e17ec8f744146a845967a00` (SHA-256 `104ee26c71d5c270ce79a6b3dced91c91013260d29a6bf18f9296c5b8c4c2b12`), in 16 bits instead of 32. `node crates/faces/web/convert-weights.ts yunet_n_dynamic.onnx` writes it again. On 359 pictures it found the same faces as the original, with boxes at most 0.1 pixels apart. The five points that the network also finds in a face are left out.

It was trained on [WIDER FACE](http://shuoyang1213.me/WIDERFACE/), photos of people from the web who were not asked, meant for research. Such collections are known to show some groups of people far more often than others, so measure again after changing anything here.

## How well it works

Faces found in pictures whose longer side has 256 pixels, as the app uses it. Below that, small faces are missed.

| Pictures | Found |
|---|---|
| 400 portraits | 100% |
| The same, much darker | 100% |
| The same, tilted | 100% |
| 400 small faces in other photos | 99.5% or more |
| 119 groups of 6 to 20, put together from portraits | 100% |
| Light, medium, tan and dark skin | 100% in each |
| With glasses, without | 100% in both |
| 543 photos without people | 1 false find |
| 251 photos of animals | 23 with a false find, mostly the animal's face |

The portraits are official ones of adults looking at the camera. **Not measured, because no freely licensed photos were at hand: children, profiles, real groups, covered faces.**

## Size and speed

The wasm file is 193 KB, 154 KB with gzip. A picture of 256 x 192 takes 14 ms on a shared cloud machine when it is quiet, and one instance needs 6 MB.
