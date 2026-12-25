import { Cpu, DatabaseZap, ExternalLink, ShieldCheck } from 'lucide-react';
import { Modal } from './Modal';

interface InfoDialogProps {
  open: boolean;
  onClose: () => void;
}

function licenceHref(file: string): string {
  return new URL(`licenses/${file}`, document.baseURI).href;
}

export function InfoDialog({ open, onClose }: InfoDialogProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      eyebrow="隐私与边界"
      title="图片只在你的浏览器里处理"
      footer={
        <button type="button" className="button primary" onClick={onClose} data-autofocus="true">
          知道了
        </button>
      }
    >
      <div className="info-feature">
        <span className="info-icon">
          <ShieldCheck size={22} />
        </span>
        <div>
          <strong>不上传</strong>
          <p>
            解码、自动识别、选区、修复、格式转换和下载全部在你的浏览器内完成。本站没有接收图片或相关数据的服务器接口，也没有统计、广告或账号系统。
          </p>
        </div>
      </div>

      <div className="info-feature">
        <span className="info-icon">
          <DatabaseZap size={22} />
        </span>
        <div>
          <strong>只下载程序需要的静态资源</strong>
          <p>
            导入图片后，自动识别会加载约 10 MB 的本机检测模型；第一次使用精细模式会加载约 30 MB 的本机纹理模型及约 14 MB 的推理运行时。这些是从本站获取的模型文件，不是上传你的图片。模型加载失败时，仍可手动选区和快速处理。
          </p>
        </div>
      </div>

      <div className="info-feature">
        <span className="info-icon">
          <Cpu size={22} />
        </span>
        <div>
          <strong>自动识别只是辅助</strong>
          <p>
            模型会漏选或误选角落里的招牌、图标或其他文字。请检查蓝色半透明选区后再处理；没有候选时可手动框选或涂抹。精细模式会重建纹理，但完全被遮挡的内容只能推测补全。
          </p>
        </div>
      </div>

      <div className="info-table">
        <div>
          <span>支持格式</span>
          <strong>静态 JPG、JPEG、PNG（不支持动图）</strong>
        </div>
        <div>
          <span>单张上限</span>
          <strong>100 MB、6400 万像素</strong>
        </div>
        <div>
          <span>会话保存</span>
          <strong>不保存。刷新或关闭页面后，队列与结果会清空。</strong>
        </div>
        <div>
          <span>建议浏览器</span>
          <strong>新版 Chrome、Edge、Safari 或 Firefox</strong>
        </div>
      </div>

      <p className="dialog-footnote">
        <a href="https://github.com/fengchengfengnb-ctrl/quitool" target="_blank" rel="noreferrer">
          项目源码与许可 <ExternalLink size={12} />
        </a>
        自动检测模型权重的许可证为 AGPL-3.0，修复模型为 MIT，ONNX Runtime 为 MIT。点击查看：
        <a href={licenceHref('Watermark-Detection-YOLO26-NOTICE.txt')} target="_blank" rel="noreferrer">
          YOLO26 检测模型说明 <ExternalLink size={12} />
        </a>
        <a href={licenceHref('MI-GAN-LICENSE.txt')} target="_blank" rel="noreferrer">
          MI-GAN <ExternalLink size={12} />
        </a>
        <a href={licenceHref('ONNX-Runtime-LICENSE.txt')} target="_blank" rel="noreferrer">
          ONNX Runtime <ExternalLink size={12} />
        </a>
      </p>
    </Modal>
  );
}

