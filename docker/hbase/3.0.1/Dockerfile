# HBase standalone 自建镜像
# 镜像内启动：内置 ZooKeeper + Master + RegionServer + REST Gateway

FROM eclipse-temurin:17-jre-jammy

ARG HBASE_VERSION=3.0.1
ARG HBASE_MIRROR=https://archive.apache.org/dist/hbase

ENV HBASE_HOME=/opt/hbase
ENV PATH=$HBASE_HOME/bin:$PATH

RUN apt-get update \
    && apt-get install -y --no-install-recommends curl procps \
    && rm -rf /var/lib/apt/lists/* \
    && curl -fsSL "${HBASE_MIRROR}/${HBASE_VERSION}/hbase-${HBASE_VERSION}-bin.tar.gz" -o /tmp/hbase.tar.gz \
    && mkdir -p /opt \
    && tar -xzf /tmp/hbase.tar.gz -C /opt \
    && mv "/opt/hbase-${HBASE_VERSION}" "$HBASE_HOME" \
    && rm -f /tmp/hbase.tar.gz

COPY hbase-site.xml $HBASE_HOME/conf/hbase-site.xml
COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

EXPOSE 2181 8080 8085 16010 16020 16030

ENTRYPOINT ["/entrypoint.sh"]
