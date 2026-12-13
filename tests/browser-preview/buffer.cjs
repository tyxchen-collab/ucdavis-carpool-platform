// Test bundle bridge for server-rendered cursor helpers; production is unchanged.
const {Buffer: BrowserBuffer} = require('next/dist/compiled/buffer');
exports.Buffer = {
  from(value, encoding = 'utf8') {
    const bytes = BrowserBuffer.from(value, encoding === 'base64url' ? 'base64' : encoding);
    return {
      toString(output = 'utf8') {
        return output === 'base64url'
          ? bytes.toString('base64').replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
          : bytes.toString(output);
      },
    };
  },
};
