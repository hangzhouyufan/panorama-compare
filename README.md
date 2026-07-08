# 全景图对比查看器

一个纯静态网页，用来对比两张 360 equirectangular 全景图。访问者打开网页后，在浏览器本地上传图片即可查看，不会把图片传到服务器。

## 功能

- 左右两个分屏分别上传全景图
- 鼠标拖动或触控拖动查看视角
- 默认同步左右视角，也可以一键解绑分别查看
- 支持滚轮或滑杆调整视野
- 支持拖放图片到左右查看区
- 适合直接部署到 GitHub Pages

## 本地打开

直接双击 `index.html` 即可使用。也可以启动一个本地静态服务器后访问：

```powershell
node -e "const http=require('http'),fs=require('fs'),path=require('path');const types={'.html':'text/html;charset=utf-8','.css':'text/css;charset=utf-8','.js':'text/javascript;charset=utf-8'};http.createServer((req,res)=>{let file=path.join(process.cwd(),req.url==='/'?'index.html':decodeURIComponent(req.url));if(!file.startsWith(process.cwd())){res.writeHead(403);return res.end();}fs.readFile(file,(err,data)=>{if(err){res.writeHead(404);return res.end('Not found');}res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'});res.end(data);});}).listen(8080,()=>console.log('http://localhost:8080'));"
```

然后打开 `http://localhost:8080`。

## 发布到 GitHub Pages

1. 新建一个 GitHub 仓库。
2. 把本文件夹中的 `index.html`、`styles.css`、`app.js` 和 `README.md` 上传到仓库根目录。
3. 进入仓库的 `Settings` -> `Pages`。
4. 在 `Build and deployment` 中选择 `Deploy from a branch`。
5. Branch 选择 `main`，目录选择 `/root`，保存。
6. 等待 GitHub 生成 Pages 链接。

## 图片格式

推荐使用 2:1 比例的 equirectangular 全景图，例如 `8192 x 4096`、`4096 x 2048` 或 `2048 x 1024`。
