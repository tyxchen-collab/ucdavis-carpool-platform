// Test preview compiler only. Reuses Next's installed compiler.
module.exports = function (source) {
  // Presentation-only fixture copy. No actions, feature gates or logic are replaced.
  const copies={
    '以下为本地数据库中已发布、尚未出发的行程。':'以下为合成行程，仅供界面预览，不代表真实发布记录。',
    '本地测试环境保留测试行程。信息由用户填写，请自行核实；':'当前列表使用合成数据，不连接真实服务；',
    '名额以数据库重新核实为准。':'此处名额来自合成数据。',
  };
  for(const [original,synthetic] of Object.entries(copies))source=source.replaceAll(original,synthetic);
  return require('next/dist/build/swc').transformSync(source, {
    filename: this.resourcePath,
    jsc: { parser: { syntax:'typescript', tsx:this.resourcePath.endsWith('.tsx') },
      transform:{react:{runtime:'automatic'}}, target:'es2022' },
    module:{type:'es6'},
  }).code;
};
