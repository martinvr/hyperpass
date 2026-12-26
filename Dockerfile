FROM python:3.12-slim
RUN pip install --no-cache-dir grpcio protobuf
WORKDIR /app
COPY proto_gen/ /app/proto_gen/
COPY examples/ /app/examples/
COPY relay.py *.html *.js *.css *.svg *.jpg *.png /app/
RUN mkdir -m 700 /data && chown 10001:10001 /data
USER 10001:10001
ENV PYTHONDONTWRITEBYTECODE=1
ENV HOST=0.0.0.0 PORT=4471 HS_GRPC=ncvpsapi.onchain.cooking:3383
EXPOSE 4471
CMD ["python3", "relay.py"]
