export default {
  generate(): never {
    throw new Error("禁止在终端输出 QQ 授权二维码");
  },
};
